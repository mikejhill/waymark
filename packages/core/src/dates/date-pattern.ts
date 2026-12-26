/** @file Dates written the way a person spells out, such as `yyyy-mm-dd (ddd)`. */

import { Dates, type PlainDate } from "./plain-date.ts";

/** The most characters a pattern may have. */
export const MAX_DATE_PATTERN = 40;

/** Letters that stand for a part of a date. */
type Code =
  "yyyy" | "yy" | "mmmm" | "mmm" | "mm" | "m" | "dddd" | "ddd" | "dd" | "d";

/** A code, or text that stays as it is. */
type Part = { readonly code: Code } | { readonly text: string };

/** Why a pattern cannot be used: a sign is wrong, a part is missing, or typed dates would be misread. */
export type DatePatternProblem = "malformed" | "incomplete" | "unreadable";

/** A date as it was typed. */
export interface WrittenDate {
  /** Null when no year was typed. */
  readonly year: number | null;
  readonly month: number;
  readonly day: number;
  /** How many characters it takes. */
  readonly length: number;
}

/** A way to write dates, spelled out with a letter code for each part of a date. */
export class DatePattern {
  static readonly #weekdays = [
    ["Sunday", "Sun"],
    ["Monday", "Mon"],
    ["Tuesday", "Tues"],
    ["Wednesday", "Wed"],
    ["Thursday", "Thurs"],
    ["Friday", "Fri"],
    ["Saturday", "Sat"],
  ] as const;
  static readonly #months = [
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
  static readonly #day: readonly Code[] = ["d", "dd"];
  static readonly #month: readonly Code[] = ["m", "mm", "mmm", "mmmm"];
  static readonly #year: readonly Code[] = ["yy", "yyyy"];
  /** Quoted text, a run of one code letter, or any other character. */
  static readonly #pieces = /'([^']*)'|y+|m+|d+|[^]/giu;
  static readonly #monthWords = DatePattern.#months
    .flatMap((name) => [name, name.slice(0, 3)])
    .join("|");

  /** What each code stands for. */
  static readonly #codes: Readonly<Record<Code, (date: PlainDate) => string>> =
    {
      yyyy: (date) => DatePattern.#padded(date.year, 4),
      yy: (date) => DatePattern.#padded(date.year % 100, 2),
      mmmm: (date) => DatePattern.monthName(date, "long"),
      mmm: (date) => DatePattern.monthName(date, "short"),
      mm: (date) => DatePattern.#padded(date.month, 2),
      m: (date) => String(date.month),
      dddd: (date) => DatePattern.weekdayName(date, "long"),
      ddd: (date) => DatePattern.weekdayName(date, "short"),
      dd: (date) => DatePattern.#padded(date.day, 2),
      d: (date) => String(date.day),
    };

  /** The pattern as it was typed. */
  readonly text: string;
  readonly #parts: readonly Part[];
  readonly #reader: RegExp;

  private constructor(text: string, parts: readonly Part[]) {
    this.text = text;
    this.#parts = parts;
    this.#reader = DatePattern.#readerOf(parts);
  }

  /** Read a pattern; null when it cannot be used. */
  static parse(text: string): DatePattern | null {
    return DatePattern.problemWith(text) === null
      ? new DatePattern(text.trim(), DatePattern.#partsOf(text.trim()) ?? [])
      : null;
  }

  /** What keeps a pattern from being used, or null. */
  static problemWith(text: string): DatePatternProblem | null {
    const trimmed = text.trim();
    const parts =
      trimmed.length > MAX_DATE_PATTERN ? null : DatePattern.#partsOf(trimmed);
    if (parts === null || DatePattern.#runsTogether(parts)) {
      return "malformed";
    }
    if (
      DatePattern.#placeOf(parts, DatePattern.#day) < 0 ||
      DatePattern.#placeOf(parts, DatePattern.#month) < 0
    ) {
      return "incomplete";
    }
    return DatePattern.#misreads(parts) ? "unreadable" : null;
  }

  /** Whether the year is written. */
  get hasYear(): boolean {
    return DatePattern.#placeOf(this.#parts, DatePattern.#year) >= 0;
  }

  /** Whether the day is written before the month. */
  get dayBeforeMonth(): boolean {
    return (
      DatePattern.#placeOf(this.#parts, DatePattern.#day) <
      DatePattern.#placeOf(this.#parts, DatePattern.#month)
    );
  }

  /** Whether the month is written before both the day and the year. */
  get startsWithMonth(): boolean {
    const year = DatePattern.#placeOf(this.#parts, DatePattern.#year);
    return (
      !this.dayBeforeMonth &&
      (year < 0 || year > DatePattern.#placeOf(this.#parts, DatePattern.#month))
    );
  }

  /** Write a date. */
  write(date: PlainDate): string {
    return this.#parts
      .map((part) =>
        "code" in part ? DatePattern.#codes[part.code](date) : part.text,
      )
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
      month: DatePattern.#monthNumber(month),
      day: Number(day),
      length: match[0].length,
    };
  }
  /** A day's name: "Thursday", or "Thurs" when short. */
  static weekdayName(date: PlainDate, length: "long" | "short"): string {
    return DatePattern.#weekdays[Dates.weekday(date)][
      length === "long" ? 0 : 1
    ];
  }

  /** A month's name: "December", or "Dec" when short. */
  static monthName(date: PlainDate, length: "long" | "short"): string {
    const name = DatePattern.#months[date.month - 1] ?? "";
    return length === "long" ? name : name.slice(0, 3);
  }

  /** A number with leading zeros. */
  static #padded(value: number, width: number): string {
    return String(value).padStart(width, "0");
  }

  /** Whether some letters are a code. */
  static #isCode(text: string): text is Code {
    return Object.hasOwn(DatePattern.#codes, text);
  }

  /** Split a pattern into its codes and the text between them; null when a run of letters is no code. */
  static #partsOf(text: string): Part[] | null {
    const parts: Part[] = [];
    for (const [all, quoted] of text.matchAll(DatePattern.#pieces)) {
      const code = all.toLowerCase();
      if (DatePattern.#isCode(code)) {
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
  static #digitsAt(part: Part | undefined, edge: "start" | "end"): number {
    if (part === undefined) {
      return 0;
    }
    if ("code" in part) {
      return /^(?:mmm|ddd)/.test(part.code) ? 0 : part.code.length;
    }
    return (edge === "start" ? /^\d/ : /\d$/).test(part.text) ? 2 : 0;
  }

  /** Whether numbers of any length touch, so that nobody could tell where one ends: `md`. */
  static #runsTogether(parts: readonly Part[]): boolean {
    return parts.some((part, index) => {
      const touching = [
        DatePattern.#digitsAt(part, "end"),
        DatePattern.#digitsAt(parts[index + 1], "start"),
      ];
      return Math.min(...touching) === 1;
    });
  }

  /** Where the first of some codes is, or -1. */
  static #placeOf(parts: readonly Part[], codes: readonly Code[]): number {
    return parts.findIndex(
      (part) => "code" in part && codes.includes(part.code),
    );
  }

  /**
   * Whether a typed date in this order would be taken for another: a year is read at the end, or
   * first with all four digits and the month after it.
   */
  static #misreads(parts: readonly Part[]): boolean {
    const year = DatePattern.#placeOf(parts, DatePattern.#year);
    const month = DatePattern.#placeOf(parts, DatePattern.#month);
    const day = DatePattern.#placeOf(parts, DatePattern.#day);
    if (year < 0 || year > Math.max(month, day)) {
      return false;
    }
    if (DatePattern.#placeOf(parts, ["mmm", "mmmm"]) >= 0) {
      return (
        year < Math.min(month, day) && DatePattern.#placeOf(parts, ["yy"]) >= 0
      );
    }
    return !(
      DatePattern.#placeOf(parts, ["yyyy"]) === year &&
      year < month &&
      month < day
    );
  }

  /** What a typed code looks like. */
  static #lookOf(code: Code): string {
    if (code.startsWith("ddd")) {
      return `(?:${DatePattern.#weekdays.flat().join("|")})`;
    }
    if (code.startsWith("mmm")) {
      return `(?:${DatePattern.#monthWords})`;
    }
    return code.length === 1 ? "\\d{1,2}" : `\\d{${String(code.length)}}`;
  }

  /** An expression for dates typed at the start of a text just as a pattern writes them. */
  static #readerOf(parts: readonly Part[]): RegExp {
    const places = new Map([
      [DatePattern.#placeOf(parts, DatePattern.#year), "year"],
      [DatePattern.#placeOf(parts, DatePattern.#month), "month"],
      [DatePattern.#placeOf(parts, DatePattern.#day), "day"],
    ]);
    const looks = parts.map((part, index) => {
      if ("text" in part) {
        return part.text
          .replace(/[\\^$.*+?()[\]{}|/]/gu, "\\$&")
          .replace(/\s+/gu, "\\s+");
      }
      const name = places.get(index);
      const look = DatePattern.#lookOf(part.code);
      return name === undefined ? look : `(?<${name}>${look})`;
    });
    // Where a pattern has no year, one is written after it when it matters.
    const year = places.has(-1) ? "(?:,?\\s+(?<year>\\d{4}))?" : "";
    return new RegExp(`^${looks.join("")}${year}(?![\\p{L}\\p{N}])`, "iu");
  }

  /** A typed month's number, from its digits or its name. */
  static #monthNumber(text: string): number {
    const start = text.slice(0, 3).toLowerCase();
    const named = DatePattern.#months.findIndex((name) =>
      name.toLowerCase().startsWith(start),
    );
    return named < 0 ? Number(text) : named + 1;
  }
}
