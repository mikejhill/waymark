/** @file The query language parser: boolean operators over terms, with commas separating lists. */

import { Dates, type PlainDate } from "../dates/index.ts";
import { DatePhrases, Words, type DateContext } from "../grammar/index.ts";
import { QueryError } from "../shared/errors.ts";
import { Terms, type DateOp, type Term } from "./terms.ts";

/** A parsed query expression. */
export type QueryNode =
  | {
      readonly kind: "and";
      readonly left: QueryNode;
      readonly right: QueryNode;
    }
  | { readonly kind: "or"; readonly left: QueryNode; readonly right: QueryNode }
  | { readonly kind: "not"; readonly operand: QueryNode }
  | {
      readonly kind: "term";
      readonly term: Term;
      readonly start: number;
      readonly end: number;
    };

/** A lexical token of the query language. */
type QueryToken =
  | {
      readonly kind: "op";
      readonly value: "&" | "|" | "!" | "(" | ")" | ",";
      readonly start: number;
    }
  | {
      readonly kind: "text";
      readonly value: string;
      readonly start: number;
      readonly end: number;
    };

const OPERATOR_VALUES = ["&", "|", "!", "(", ")", ","] as const;

/** Splits a query into operators and terms. */
class QueryTokenizer {
  static readonly #operators: ReadonlySet<string> = new Set(OPERATOR_VALUES);

  /** Split a query into operator and text tokens. */
  static tokenize(query: string): QueryToken[] {
    const tokens: QueryToken[] = [];
    let index = 0;
    while (index < query.length) {
      const char = query.charAt(index);
      if (/\s/.test(char)) {
        index++;
        continue;
      }
      const op = OPERATOR_VALUES.find((value) => value === char);
      if (op !== undefined) {
        tokens.push({ kind: "op", value: op, start: index });
        index++;
        continue;
      }
      const text = QueryTokenizer.#readText(query, index);
      tokens.push({
        kind: "text",
        value: text.value.trim(),
        start: index,
        end: index + query.slice(index, text.end).trimEnd().length,
      });
      index = text.end;
    }
    return tokens;
  }

  /** Read a quoted run starting at `index`; returns the text and the index after the closing quote. */
  static #readQuoted(
    query: string,
    index: number,
  ): { text: string; next: number } {
    const close = query.indexOf('"', index + 1);
    if (close === -1) {
      throw new QueryError(
        "Close the quote that starts here",
        index,
        index + 1,
      );
    }
    return { text: query.slice(index + 1, close), next: close + 1 };
  }

  /** Read one text term, honoring quotes and backslash escapes, up to the next operator. */
  static #readText(
    query: string,
    start: number,
  ): { value: string; end: number } {
    let value = "";
    let index = start;
    while (index < query.length) {
      const char = query.charAt(index);
      if (
        QueryTokenizer.#operators.has(char) &&
        !(char === "!" && value.trim() !== "")
      ) {
        break;
      }
      if (char === '"') {
        const quoted = QueryTokenizer.#readQuoted(query, index);
        value += `"${quoted.text}"`;
        index = quoted.next;
        continue;
      }
      value += char === "\\" ? query.charAt(index + 1) : char;
      index += char === "\\" ? 2 : 1;
    }
    return { value, end: index };
  }
}

/** Where a term stands in the query. */
interface Span {
  readonly start: number;
  readonly end: number;
}

/** Reads single filter terms. */
export class TermParser {
  static readonly #fixedTerms: ReadonlyMap<string, Term> = new Map<
    string,
    Term
  >([
    ["all", Terms.all],
    ["view all", Terms.all],
    ["overdue", Terms.overdue],
    ["od", Terms.overdue],
    ["no date", Terms.noDate],
    ["no due date", Terms.noDate],
    ["no time", Terms.noTime],
    ["no deadline", Terms.noDeadline],
    ["no labels", Terms.noLabels],
    ["no priority", Terms.priority(4)],
    ["assigned", Terms.assigned],
    ["unassigned", Terms.unassigned],
    ["mine", Terms.mine],
    ["+me", Terms.assignee(null)],
    ["p1", Terms.priority(1)],
    ["p2", Terms.priority(2)],
    ["p3", Terms.priority(3)],
    ["p4", Terms.priority(4)],
    ["focus", Terms.focus],
    ["recurring", Terms.recurring],
    ["subtask", Terms.subtask],
    ["subtasks", Terms.subtask],
    ["uncompletable", Terms.uncompletable],
    ["note", Terms.uncompletable],
    ["notes", Terms.uncompletable],
  ]);
  /** Every term that is a word of its own, for a guide to hold itself against. */
  static readonly words: readonly string[] = [
    ...TermParser.#fixedTerms.keys(),
    "today",
    "tomorrow",
    "yesterday",
  ];
  static readonly #dayWords: ReadonlyMap<string, number> = new Map([
    ["today", 0],
    ["tomorrow", 1],
    ["yesterday", -1],
  ]);
  static readonly #keyed =
    /^(due|date|deadline|created)(?:\s+(before|after))?\s*:\s*\S/;
  static readonly #within = /^(?:next\s+)?(-?)(\d{1,3})\s+days?$/;

  readonly #context: DateContext;

  constructor(context: DateContext) {
    this.#context = context;
  }

  /** Parse one text term. */
  parse(raw: string, at: Span): Term {
    const lower = raw.toLowerCase().replace(/\s+/g, " ");
    const fixed = TermParser.#fixedTerms.get(lower);
    if (fixed !== undefined) {
      return fixed;
    }
    const day = TermParser.#dayWords.get(lower);
    if (day !== undefined) {
      return Terms.due("on", Dates.addDays(this.#context.today, day), null);
    }
    if (lower.startsWith("search:")) {
      return Terms.search(raw.slice(raw.indexOf(":") + 1).trim());
    }
    if (lower.startsWith("team:")) {
      return Terms.team(
        TermParser.#namePattern(raw.slice(raw.indexOf(":") + 1)),
      );
    }
    const term =
      TermParser.#sigilTerm(raw) ??
      this.#keyedTerm(lower, raw, at) ??
      this.#withinTerm(lower);
    if (term === null) {
      throw new QueryError(
        `Unknown filter "${raw}"; use "search: ${raw}" to find text`,
        at.start,
        at.end,
      );
    }
    return term;
  }

  /** Turn a name with `*` wildcards (and optional quotes) into an anchored, case-insensitive pattern. */
  static #namePattern(raw: string): RegExp {
    const name = raw.trim().replace(/^"(.*)"$/, "$1");
    const escaped = name
      .split("*")
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*");
    return new RegExp(`^${escaped}$`, "i");
  }

  /** Parse the date phrase after a `date:`-style keyword. */
  #datePhrase(
    text: string,
    at: Span,
  ): { date: PlainDate; time: number | null } {
    const words = Words.split(text);
    const match = new DatePhrases(words, this.#context).dateTimeAt(0);
    if (match?.end !== words.length) {
      throw new QueryError(`"${text}" is not a date`, at.start, at.end);
    }
    return { date: match.value.date, time: match.value.time?.minutes ?? null };
  }

  /** Parse a `due:`, `date before:`, `deadline after:`, or `created:` term. */
  #keyedTerm(lower: string, raw: string, at: Span): Term | null {
    const match = TermParser.#keyed.exec(lower);
    if (match === null) {
      return null;
    }
    const field = match[1] ?? "";
    const op: DateOp =
      match[2] === "before" || match[2] === "after" ? match[2] : "on";
    const phrase = raw.slice(raw.indexOf(":") + 1).trim();
    const { date, time } = this.#datePhrase(phrase, at);
    if (field === "deadline") {
      return Terms.deadline(op, date);
    }
    return field === "created"
      ? Terms.created(op, date)
      : Terms.due(op, date, time);
  }

  /** Parse `7 days`, `next 7 days`, or `-7 days`. */
  #withinTerm(lower: string): Term | null {
    const match = TermParser.#within.exec(lower);
    if (match === null) {
      return null;
    }
    const days = Number(match[2]);
    if (match[1] === "-") {
      return Terms.dueWithin(
        Dates.addDays(this.#context.today, -days),
        Dates.addDays(this.#context.today, -1),
      );
    }
    return Terms.dueWithin(null, Dates.addDays(this.#context.today, days - 1));
  }

  /** Parse a term that starts with a sigil: `@label`, `#project`, `##project`, `/section`, `+person`. */
  static #sigilTerm(raw: string): Term | null {
    if (raw.startsWith("##")) {
      return Terms.project(
        TermParser.#namePattern(raw.slice(2)),
        true,
        raw.slice(2),
      );
    }
    if (raw.startsWith("#")) {
      return Terms.project(
        TermParser.#namePattern(raw.slice(1)),
        false,
        raw.slice(1),
      );
    }
    if (raw.startsWith("@")) {
      return Terms.label(TermParser.#namePattern(raw.slice(1)), raw.slice(1));
    }
    if (raw.startsWith("/")) {
      return Terms.section(TermParser.#namePattern(raw.slice(1)));
    }
    if (raw.startsWith("+")) {
      return Terms.assignee(TermParser.#namePattern(raw.slice(1)));
    }
    return null;
  }
}

/** Recursive-descent parser over the token list. */
export class QueryParser {
  readonly #tokens: readonly QueryToken[];
  readonly #context: DateContext;
  readonly #length: number;
  #index = 0;

  private constructor(
    tokens: readonly QueryToken[],
    context: DateContext,
    length: number,
  ) {
    this.#tokens = tokens;
    this.#context = context;
    this.#length = length;
  }

  /** Parse every comma-separated list. */
  parseLists(): QueryNode[] {
    const lists = [this.#parseOr()];
    while (this.#acceptOp(",")) {
      lists.push(this.#parseOr());
    }
    const extra = this.#tokens[this.#index];
    if (extra !== undefined) {
      throw new QueryError(
        "Expected an operator such as & or |",
        extra.start,
        extra.kind === "text" ? extra.end : extra.start + 1,
      );
    }
    return lists;
  }

  /**
   * Parse a query into one expression per comma-separated list.
   * @throws QueryError with the position of the first problem.
   */
  static parse(query: string, context: DateContext): QueryNode[] {
    if (query.trim() === "") {
      throw new QueryError("Enter a filter, such as today | overdue", 0);
    }
    return new QueryParser(
      QueryTokenizer.tokenize(query),
      context,
      query.length,
    ).parseLists();
  }

  /** Consume an operator token when it is next. */
  #acceptOp(value: string): boolean {
    const token = this.#tokens[this.#index];
    if (token?.kind === "op" && token.value === value) {
      this.#index++;
      return true;
    }
    return false;
  }

  /** `a | b`. */
  #parseOr(): QueryNode {
    let left = this.#parseAnd();
    while (this.#acceptOp("|")) {
      left = { kind: "or", left, right: this.#parseAnd() };
    }
    return left;
  }

  /** `a & b`. */
  #parseAnd(): QueryNode {
    let left = this.#parseNot();
    while (this.#acceptOp("&")) {
      left = { kind: "and", left, right: this.#parseNot() };
    }
    return left;
  }

  /** `!a`. */
  #parseNot(): QueryNode {
    if (this.#acceptOp("!")) {
      return { kind: "not", operand: this.#parseNot() };
    }
    return this.#parsePrimary();
  }

  /** `(a)` or a term. */
  #parsePrimary(): QueryNode {
    const token = this.#tokens[this.#index];
    if (token === undefined) {
      throw new QueryError("Expected a filter here", this.#length);
    }
    if (this.#acceptOp("(")) {
      const inner = this.#parseOr();
      if (!this.#acceptOp(")")) {
        throw new QueryError(
          "Close the parenthesis that starts here",
          token.start,
          token.start + 1,
        );
      }
      return inner;
    }
    if (token.kind === "op") {
      throw new QueryError(
        `Unexpected "${token.value}"`,
        token.start,
        token.start + 1,
      );
    }
    this.#index++;
    return {
      kind: "term",
      term: new TermParser(this.#context).parse(token.value, token),
      start: token.start,
      end: token.end,
    };
  }
}
