/** @file Calendar dates without time zones, and the arithmetic the grammar and recurrence need. */

import { ValidationError } from "../shared/errors.ts";

/** A calendar date with no time or time zone. Months and days count from 1. */
export interface PlainDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** Day of the week, 0 for Sunday through 6 for Saturday. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Arithmetic and text for calendar dates. */
export class Dates {
  static readonly #msPerDay = 86_400_000;
  static readonly #isoDate = /^(\d{4})-(\d{2})-(\d{2})$/;

  /**
   * Build a date, normalizing overflow the way `Date.UTC` does (January 32 becomes February 1).
   * @returns The normalized date.
   */
  static of(year: number, month: number, day: number): PlainDate {
    return Dates.#fromEpochDay(
      Math.round(Date.UTC(year, month - 1, day) / Dates.#msPerDay),
    );
  }

  /** Convert a date to days since 1970-01-01. */
  static toEpochDay(date: PlainDate): number {
    return Math.round(
      Date.UTC(date.year, date.month - 1, date.day) / Dates.#msPerDay,
    );
  }

  /** Whether a text is a real date, written YYYY-MM-DD. */
  static isDate(text: string): boolean {
    try {
      Dates.parse(text);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Parse an ISO `YYYY-MM-DD` date.
   * @throws ValidationError when the text is not a real calendar date.
   */
  static parse(text: string): PlainDate {
    const match = Dates.#isoDate.exec(text);
    if (match === null) {
      throw new ValidationError(`"${text}" is not a YYYY-MM-DD date`);
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = Dates.of(year, month, day);
    if (date.month !== month || date.day !== day) {
      throw new ValidationError(`"${text}" is not a real calendar date`);
    }
    return date;
  }

  /** Format a date as ISO `YYYY-MM-DD`. */
  static format(date: PlainDate): string {
    const year = String(date.year).padStart(4, "0");
    const month = String(date.month).padStart(2, "0");
    const day = String(date.day).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  /** Add whole days, which may be negative. */
  static addDays(date: PlainDate, days: number): PlainDate {
    return Dates.#fromEpochDay(Dates.toEpochDay(date) + days);
  }

  /** Number of days in a month. */
  static daysInMonth(year: number, month: number): number {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }

  /** Add whole months, clamping the day to the end of shorter months (Jan 31 + 1 month = Feb 28). */
  static addMonths(date: PlainDate, months: number): PlainDate {
    const index = date.year * 12 + (date.month - 1) + months;
    const year = Math.floor(index / 12);
    const month = index - year * 12 + 1;
    return {
      year,
      month,
      day: Math.min(date.day, Dates.daysInMonth(year, month)),
    };
  }

  /** Day of the week. */
  static weekday(date: PlainDate): Weekday {
    // 1970-01-01 was a Thursday (4).
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a remainder of seven is a weekday
    return ((((Dates.toEpochDay(date) + 4) % 7) + 7) % 7) as Weekday;
  }

  /** Negative when `a` is earlier than `b`, zero when equal, positive when later. */
  static compare(a: PlainDate, b: PlainDate): number {
    return Dates.toEpochDay(a) - Dates.toEpochDay(b);
  }

  /** Whole days from `from` to `to`; negative when `to` is earlier. */
  static daysBetween(from: PlainDate, to: PlainDate): number {
    return Dates.toEpochDay(to) - Dates.toEpochDay(from);
  }

  /** Whole calendar months from `from`'s month to `to`'s month. */
  static monthsBetween(from: PlainDate, to: PlainDate): number {
    return (to.year - from.year) * 12 + (to.month - from.month);
  }

  /** The first day of the week containing `date`, for weeks that start on `weekStart`. */
  static startOfWeek(date: PlainDate, weekStart: Weekday): PlainDate {
    const offset = (Dates.weekday(date) - weekStart + 7) % 7;
    return Dates.addDays(date, -offset);
  }

  /** The next date on or after `date` that falls on `day`. */
  static nextWeekdayOnOrAfter(date: PlainDate, day: Weekday): PlainDate {
    return Dates.addDays(date, (day - Dates.weekday(date) + 7) % 7);
  }

  /** The last day of the month containing `date`. */
  static endOfMonth(date: PlainDate): PlainDate {
    return { ...date, day: Dates.daysInMonth(date.year, date.month) };
  }

  /** True when both values are the same calendar date. */
  static isSame(a: PlainDate, b: PlainDate): boolean {
    return a.year === b.year && a.month === b.month && a.day === b.day;
  }

  /** Convert days since 1970-01-01 to a date. */
  static #fromEpochDay(epochDay: number): PlainDate {
    const date = new Date(epochDay * Dates.#msPerDay);
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
    };
  }
}
