/** @file Dates written the way a person spells out, such as `yyyy-mm-dd (ddd)`. */

import { weekday, type PlainDate } from "./plain-date.js";

/** The most characters a pattern may have. */
export const MAX_DATE_PATTERN = 40;

const WEEKDAYS = [
  ["Sunday", "Sun"],
  ["Monday", "Mon"],
  ["Tuesday", "Tues"],
  ["Wednesday", "Wed"],
  ["Thursday", "Thurs"],
  ["Friday", "Fri"],
  ["Saturday", "Sat"],
] as const;

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

/** A day's name: "Thursday", or "Thurs" when short. */
export function weekdayName(date: PlainDate, length: "long" | "short"): string {
  return WEEKDAYS[weekday(date)][length === "long" ? 0 : 1];
}

/** A month's name: "December", or "Dec" when short. */
export function monthName(date: PlainDate, length: "long" | "short"): string {
  const name = MONTHS[date.month - 1] ?? "";
  return length === "long" ? name : name.slice(0, 3);
}

/** A number with leading zeros. */
function padded(value: number, width: number): string {
  return String(value).padStart(width, "0");
}

/** What each code stands for. */
const CODES = {
  yyyy: (date) => padded(date.year, 4),
  yy: (date) => padded(date.year % 100, 2),
  mmmm: (date) => monthName(date, "long"),
  mmm: (date) => monthName(date, "short"),
  mm: (date) => padded(date.month, 2),
  m: (date) => String(date.month),
  dddd: (date) => weekdayName(date, "long"),
  ddd: (date) => weekdayName(date, "short"),
  dd: (date) => padded(date.day, 2),
  d: (date) => String(date.day),
} as const satisfies Record<string, (date: PlainDate) => string>;

/** Letters that stand for a part of a date. */
type Code = keyof typeof CODES;

/** A code, or text that stays as it is. */
type Part = { readonly code: Code } | { readonly text: string };

const DAY: readonly Code[] = ["d", "dd"];
const MONTH: readonly Code[] = ["m", "mm", "mmm", "mmmm"];
const YEAR: readonly Code[] = ["yy", "yyyy"];

/** Quoted text, a run of one code letter, or any other character. */
const PARTS = /'([^']*)'|y+|m+|d+|[^]/giu;

/** Why a pattern cannot be used: a sign is wrong, a part is missing, or typed dates would be misread. */
export type DatePatternProblem = "malformed" | "incomplete" | "unreadable";

/** Whether some letters are a code. */
function isCode(text: string): text is Code {
  return Object.hasOwn(CODES, text);
}

/** Split a pattern into its codes and the text between them; null when a run of letters is no code. */
function partsOf(text: string): Part[] | null {
  const parts: Part[] = [];
  for (const [all, quoted] of text.matchAll(PARTS)) {
    const code = all.toLowerCase();
    if (isCode(code)) {
      parts.push({ code });
    } else if (quoted === undefined && /^['ymd]/iu.test(all)) {
      return null;
    } else if (quoted !== "") {
      parts.push({ text: quoted ?? all });
    }
  }
  return parts;
}

/** How many digits a part surely has at one of its ends: 0 for none, 1 when it may have more. */
function digitsAt(part: Part | undefined, edge: "start" | "end"): number {
  if (part === undefined) {
    return 0;
  }
  if ("code" in part) {
    return /^(?:mmm|ddd)/.test(part.code) ? 0 : part.code.length;
  }
  return (edge === "start" ? /^\d/ : /\d$/).test(part.text) ? 2 : 0;
}

/** Whether numbers of any length touch, so that nobody could tell where one ends: `md`. */
function runsTogether(parts: readonly Part[]): boolean {
  return parts.some((part, index) => {
    const touching = [
      digitsAt(part, "end"),
      digitsAt(parts[index + 1], "start"),
    ];
    return Math.min(...touching) === 1;
  });
}

/** Where the first of some codes is, or -1. */
function placeOf(parts: readonly Part[], codes: readonly Code[]): number {
  return parts.findIndex((part) => "code" in part && codes.includes(part.code));
}

/**
 * Whether a typed date in this order would be taken for another: a year is read at the end, or
 * first with all four digits and the month after it.
 */
function misreads(parts: readonly Part[]): boolean {
  const year = placeOf(parts, YEAR);
  const month = placeOf(parts, MONTH);
  const day = placeOf(parts, DAY);
  if (year < 0 || year > Math.max(month, day)) {
    return false;
  }
  if (placeOf(parts, ["mmm", "mmmm"]) >= 0) {
    return year < Math.min(month, day) && placeOf(parts, ["yy"]) >= 0;
  }
  return !(placeOf(parts, ["yyyy"]) === year && year < month && month < day);
}

/** A date as it was typed. */
export interface WrittenDate {
  /** Null when no year was typed. */
  readonly year: number | null;
  readonly month: number;
  readonly day: number;
  /** How many characters it takes. */
  readonly length: number;
}

const MONTH_WORDS = MONTHS.flatMap((name) => [name, name.slice(0, 3)]).join(
  "|",
);

/** What a typed code looks like. */
function lookOf(code: Code): string {
  if (code.startsWith("ddd")) {
    return `(?:${WEEKDAYS.flat().join("|")})`;
  }
  if (code.startsWith("mmm")) {
    return `(?:${MONTH_WORDS})`;
  }
  return code.length === 1 ? "\\d{1,2}" : `\\d{${String(code.length)}}`;
}

/** An expression for dates typed at the start of a text just as a pattern writes them. */
function readerOf(parts: readonly Part[]): RegExp {
  const places = new Map([
    [placeOf(parts, YEAR), "year"],
    [placeOf(parts, MONTH), "month"],
    [placeOf(parts, DAY), "day"],
  ]);
  const looks = parts.map((part, index) => {
    if ("text" in part) {
      return part.text
        .replace(/[\\^$.*+?()[\]{}|/]/gu, "\\$&")
        .replace(/\s+/gu, "\\s+");
    }
    const name = places.get(index);
    const look = lookOf(part.code);
    return name === undefined ? look : `(?<${name}>${look})`;
  });
  // Where a pattern has no year, one is written after it when it matters.
  const year = places.has(-1) ? "(?:,?\\s+(?<year>\\d{4}))?" : "";
  return new RegExp(`^${looks.join("")}${year}(?![\\p{L}\\p{N}])`, "iu");
}

/** A typed month's number, from its digits or its name. */
function monthNumber(text: string): number {
  const start = text.slice(0, 3).toLowerCase();
  const named = MONTHS.findIndex((name) =>
    name.toLowerCase().startsWith(start),
  );
  return named < 0 ? Number(text) : named + 1;
}

/** A way to write dates, spelled out with a letter code for each part of a date. */
export class DatePattern {
  /** The pattern as it was typed. */
  readonly text: string;
  readonly #parts: readonly Part[];
  readonly #reader: RegExp;

  private constructor(text: string, parts: readonly Part[]) {
    this.text = text;
    this.#parts = parts;
    this.#reader = readerOf(parts);
  }

  /** Read a pattern; null when it cannot be used. */
  static parse(text: string): DatePattern | null {
    return DatePattern.problemWith(text) === null
      ? new DatePattern(text.trim(), partsOf(text.trim()) ?? [])
      : null;
  }

  /** What keeps a pattern from being used, or null. */
  static problemWith(text: string): DatePatternProblem | null {
    const trimmed = text.trim();
    const parts = trimmed.length > MAX_DATE_PATTERN ? null : partsOf(trimmed);
    if (parts === null || runsTogether(parts)) {
      return "malformed";
    }
    if (placeOf(parts, DAY) < 0 || placeOf(parts, MONTH) < 0) {
      return "incomplete";
    }
    return misreads(parts) ? "unreadable" : null;
  }

  /** Whether the year is written. */
  get hasYear(): boolean {
    return placeOf(this.#parts, YEAR) >= 0;
  }

  /** Whether the day is written before the month. */
  get dayBeforeMonth(): boolean {
    return placeOf(this.#parts, DAY) < placeOf(this.#parts, MONTH);
  }

  /** Whether the month is written before both the day and the year. */
  get startsWithMonth(): boolean {
    const year = placeOf(this.#parts, YEAR);
    return (
      !this.dayBeforeMonth && (year < 0 || year > placeOf(this.#parts, MONTH))
    );
  }

  /** Write a date. */
  write(date: PlainDate): string {
    return this.#parts
      .map((part) => ("code" in part ? CODES[part.code](date) : part.text))
      .join("");
  }

  /** Read a date typed as this pattern writes it at the start of a text. It may not be a real day. */
  read(text: string): WrittenDate | null {
    const match = this.#reader.exec(text);
    if (match === null) {
      return null;
    }
    const { year, month = "", day } = match.groups ?? {};
    return {
      year: year === undefined ? null : Number(year.padStart(4, "20")),
      month: monthNumber(month),
      day: Number(day),
      length: match[0].length,
    };
  }
}
