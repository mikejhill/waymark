/** @file The query language parser: boolean operators over terms, with commas separating lists. */

import { addDays, type PlainDate } from "../dates/index.js";
import {
  parseDateTime,
  splitWords,
  type DateContext,
} from "../grammar/index.js";
import { QueryError } from "../shared/errors.js";

import {
  allTerm,
  assignedTerm,
  assigneeTerm,
  createdTerm,
  deadlineTerm,
  dueTerm,
  dueWithinTerm,
  labelTerm,
  mineTerm,
  noDateTerm,
  noDeadlineTerm,
  noLabelsTerm,
  noTimeTerm,
  overdueTerm,
  priorityTerm,
  projectTerm,
  recurringTerm,
  searchTerm,
  sectionTerm,
  subtaskTerm,
  teamTerm,
  unassignedTerm,
  uncompletableTerm,
  type DateOp,
  type Term,
} from "./terms.js";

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
const OPERATORS: ReadonlySet<string> = new Set(OPERATOR_VALUES);

/** Read a quoted run starting at `index`; returns the text and the index after the closing quote. */
function readQuoted(
  query: string,
  index: number,
): { text: string; next: number } {
  const close = query.indexOf('"', index + 1);
  if (close === -1) {
    throw new QueryError("Close the quote that starts here", index, index + 1);
  }
  return { text: query.slice(index + 1, close), next: close + 1 };
}

/** Read one text term, honoring quotes and backslash escapes, up to the next operator. */
function readText(
  query: string,
  start: number,
): { value: string; end: number } {
  let value = "";
  let index = start;
  while (index < query.length) {
    const char = query.charAt(index);
    if (OPERATORS.has(char) && !(char === "!" && value.trim() !== "")) {
      break;
    }
    if (char === '"') {
      const quoted = readQuoted(query, index);
      value += `"${quoted.text}"`;
      index = quoted.next;
      continue;
    }
    value += char === "\\" ? query.charAt(index + 1) : char;
    index += char === "\\" ? 2 : 1;
  }
  return { value, end: index };
}

/** Split a query into operator and text tokens. */
function tokenize(query: string): QueryToken[] {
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
    const text = readText(query, index);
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

/** Turn a name with `*` wildcards (and optional quotes) into an anchored, case-insensitive pattern. */
function namePattern(raw: string): RegExp {
  const name = raw.trim().replace(/^"(.*)"$/, "$1");
  const escaped = name
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${escaped}$`, "i");
}

/** Where a term stands in the query. */
interface Span {
  readonly start: number;
  readonly end: number;
}

/** Parse the date phrase after a `date:`-style keyword. */
function datePhrase(
  text: string,
  at: Span,
  context: DateContext,
): { date: PlainDate; time: number | null } {
  const words = splitWords(text);
  const match = parseDateTime(words, 0, context);
  if (match?.end !== words.length) {
    throw new QueryError(`"${text}" is not a date`, at.start, at.end);
  }
  return { date: match.value.date, time: match.value.time?.minutes ?? null };
}

const FIXED_TERMS: ReadonlyMap<string, Term> = new Map<string, Term>([
  ["all", allTerm],
  ["view all", allTerm],
  ["overdue", overdueTerm],
  ["od", overdueTerm],
  ["no date", noDateTerm],
  ["no due date", noDateTerm],
  ["no time", noTimeTerm],
  ["no deadline", noDeadlineTerm],
  ["no labels", noLabelsTerm],
  ["no priority", priorityTerm(4)],
  ["assigned", assignedTerm],
  ["unassigned", unassignedTerm],
  ["mine", mineTerm],
  ["+me", assigneeTerm(null)],
  ["p1", priorityTerm(1)],
  ["p2", priorityTerm(2)],
  ["p3", priorityTerm(3)],
  ["p4", priorityTerm(4)],
  ["recurring", recurringTerm],
  ["subtask", subtaskTerm],
  ["subtasks", subtaskTerm],
  ["uncompletable", uncompletableTerm],
  ["note", uncompletableTerm],
  ["notes", uncompletableTerm],
]);

/** Every term that is a word of its own, for a guide to hold itself against. */
export const FILTER_WORDS: readonly string[] = [
  ...FIXED_TERMS.keys(),
  "today",
  "tomorrow",
  "yesterday",
];

const DAY_WORDS: ReadonlyMap<string, number> = new Map([
  ["today", 0],
  ["tomorrow", 1],
  ["yesterday", -1],
]);

const KEYED = /^(due|date|deadline|created)(?:\s+(before|after))?\s*:\s*(.+)$/;
const WITHIN = /^(?:next\s+)?(-?)(\d{1,3})\s+days?$/;

/** Parse a `due:`, `date before:`, `deadline after:`, or `created:` term. */
function keyedTerm(
  lower: string,
  raw: string,
  at: Span,
  context: DateContext,
): Term | null {
  const match = KEYED.exec(lower);
  if (match === null) {
    return null;
  }
  const field = match[1] ?? "";
  const op: DateOp =
    match[2] === "before" || match[2] === "after" ? match[2] : "on";
  const phrase = raw.slice(raw.indexOf(":") + 1).trim();
  const { date, time } = datePhrase(phrase, at, context);
  if (field === "deadline") {
    return deadlineTerm(op, date);
  }
  return field === "created" ? createdTerm(op, date) : dueTerm(op, date, time);
}

/** Parse `7 days`, `next 7 days`, or `-7 days`. */
function withinTerm(lower: string, context: DateContext): Term | null {
  const match = WITHIN.exec(lower);
  if (match === null) {
    return null;
  }
  const days = Number(match[2]);
  if (match[1] === "-") {
    return dueWithinTerm(
      addDays(context.today, -days),
      addDays(context.today, -1),
    );
  }
  return dueWithinTerm(null, addDays(context.today, days - 1));
}

/** Parse a term that starts with a sigil: `@label`, `#project`, `##project`, `/section`, `+person`. */
function sigilTerm(raw: string): Term | null {
  if (raw.startsWith("##")) {
    return projectTerm(namePattern(raw.slice(2)), true, raw.slice(2));
  }
  if (raw.startsWith("#")) {
    return projectTerm(namePattern(raw.slice(1)), false, raw.slice(1));
  }
  if (raw.startsWith("@")) {
    return labelTerm(namePattern(raw.slice(1)), raw.slice(1));
  }
  if (raw.startsWith("/")) {
    return sectionTerm(namePattern(raw.slice(1)));
  }
  if (raw.startsWith("+")) {
    return assigneeTerm(namePattern(raw.slice(1)));
  }
  return null;
}

/** Parse one text term. */
function parseTerm(raw: string, at: Span, context: DateContext): Term {
  const lower = raw.toLowerCase().replace(/\s+/g, " ");
  const fixed = FIXED_TERMS.get(lower);
  if (fixed !== undefined) {
    return fixed;
  }
  const day = DAY_WORDS.get(lower);
  if (day !== undefined) {
    return dueTerm("on", addDays(context.today, day), null);
  }
  if (lower.startsWith("search:")) {
    return searchTerm(raw.slice(raw.indexOf(":") + 1).trim());
  }
  if (lower.startsWith("team:")) {
    return teamTerm(namePattern(raw.slice(raw.indexOf(":") + 1)));
  }
  const term =
    sigilTerm(raw) ??
    keyedTerm(lower, raw, at, context) ??
    withinTerm(lower, context);
  if (term === null) {
    throw new QueryError(
      `Unknown filter "${raw}"; use "search: ${raw}" to find text`,
      at.start,
      at.end,
    );
  }
  return term;
}

/** Recursive-descent parser over the token list. */
class Parser {
  readonly #tokens: readonly QueryToken[];
  readonly #context: DateContext;
  readonly #length: number;
  #index = 0;

  constructor(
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
      term: parseTerm(token.value, token, this.#context),
      start: token.start,
      end: token.end,
    };
  }
}

/**
 * Parse a query into one expression per comma-separated list.
 * @throws QueryError with the position of the first problem.
 */
export function parseQuery(query: string, context: DateContext): QueryNode[] {
  if (query.trim() === "") {
    throw new QueryError("Enter a filter, such as today | overdue", 0);
  }
  return new Parser(tokenize(query), context, query.length).parseLists();
}
