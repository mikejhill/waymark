/** @file Reads single filter terms, such as `#Home`, `p1`, or `due before: friday`. */

import { Dates, type PlainDate } from "../dates/index.ts";
import { DatePhrases, Words, type DateContext } from "../grammar/index.ts";
import { QueryError } from "../shared/errors.ts";
import { Terms, type DateOp, type Term } from "./terms.ts";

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

  /** How many parts with a `*` between them can match: the longest name has 120 characters. */
  static readonly #mostParts = 122;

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
        TermParser.namePattern(raw.slice(raw.indexOf(":") + 1)),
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

  /** Whether some text can be read as one term. */
  reads(raw: string): boolean {
    try {
      this.parse(raw, { start: 0, end: 0 });
      return true;
    } catch (error: unknown) {
      if (error instanceof QueryError) {
        return false;
      }
      throw error;
    }
  }

  /**
   * Turn a name with `*` wildcards (and optional quotes) into an anchored, case-insensitive pattern.
   * Each part is taken where it is found first and never looked for again, `(?=(…))\1`, so that
   * many wildcards stay quick.
   */
  static namePattern(raw: string): RegExp {
    const name = raw.trim().replace(/^"(.*)"$/, "$1");
    const parts = name.split(/\*+/);
    if (parts.length > TermParser.#mostParts) {
      // No name has as many; a pattern this long is more than can be made.
      return /(?!)/;
    }
    const escaped = parts
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .reduce((before, part, index, { length }) =>
        index === length - 1
          ? `${before}.*${part}`
          : `${before}(?=(.*?${part}))\\${String(index)}`,
      );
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
        TermParser.namePattern(raw.slice(2)),
        true,
        raw.slice(2),
      );
    }
    if (raw.startsWith("#")) {
      return Terms.project(
        TermParser.namePattern(raw.slice(1)),
        false,
        raw.slice(1),
      );
    }
    if (raw.startsWith("@")) {
      return Terms.label(TermParser.namePattern(raw.slice(1)), raw.slice(1));
    }
    if (raw.startsWith("/")) {
      return Terms.section(TermParser.namePattern(raw.slice(1)));
    }
    if (raw.startsWith("+")) {
      return Terms.assignee(TermParser.namePattern(raw.slice(1)));
    }
    return null;
  }
}
