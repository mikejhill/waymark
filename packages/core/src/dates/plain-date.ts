/** @file Calendar dates without time zones, and the arithmetic the grammar and recurrence need. */

import { ValidationError } from "../shared/errors.js";

/** A calendar date with no time or time zone. Months and days count from 1. */
export interface PlainDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** Day of the week, 0 for Sunday through 6 for Saturday. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

const MS_PER_DAY = 86_400_000;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Build a date, normalizing overflow the way `Date.UTC` does (January 32 becomes February 1).
 * @returns The normalized date.
 */
export function plainDate(year: number, month: number, day: number): PlainDate {
  return fromEpochDay(Math.round(Date.UTC(year, month - 1, day) / MS_PER_DAY));
}

/** Convert days since 1970-01-01 to a date. */
export function fromEpochDay(epochDay: number): PlainDate {
  const date = new Date(epochDay * MS_PER_DAY);
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

/** Convert a date to days since 1970-01-01. */
export function toEpochDay(date: PlainDate): number {
  return Math.round(Date.UTC(date.year, date.month - 1, date.day) / MS_PER_DAY);
}

/**
 * Parse an ISO `YYYY-MM-DD` date.
 * @throws ValidationError when the text is not a real calendar date.
 */
export function parseIsoDate(text: string): PlainDate {
  const match = ISO_DATE.exec(text);
  if (match === null) {
    throw new ValidationError(`"${text}" is not a YYYY-MM-DD date`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = plainDate(year, month, day);
  if (date.month !== month || date.day !== day) {
    throw new ValidationError(`"${text}" is not a real calendar date`);
  }
  return date;
}

/** Format a date as ISO `YYYY-MM-DD`. */
export function formatIsoDate(date: PlainDate): string {
  const year = String(date.year).padStart(4, "0");
  const month = String(date.month).padStart(2, "0");
  const day = String(date.day).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Add whole days, which may be negative. */
export function addDays(date: PlainDate, days: number): PlainDate {
  return fromEpochDay(toEpochDay(date) + days);
}

/** Number of days in a month. */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Add whole months, clamping the day to the end of shorter months (Jan 31 + 1 month = Feb 28). */
export function addMonths(date: PlainDate, months: number): PlainDate {
  const index = date.year * 12 + (date.month - 1) + months;
  const year = Math.floor(index / 12);
  const month = index - year * 12 + 1;
  return { year, month, day: Math.min(date.day, daysInMonth(year, month)) };
}

/** Day of the week. */
export function weekday(date: PlainDate): Weekday {
  // 1970-01-01 was a Thursday (4).
  return ((((toEpochDay(date) + 4) % 7) + 7) % 7) as Weekday;
}

/** Negative when `a` is earlier than `b`, zero when equal, positive when later. */
export function compareDates(a: PlainDate, b: PlainDate): number {
  return toEpochDay(a) - toEpochDay(b);
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: PlainDate, to: PlainDate): number {
  return toEpochDay(to) - toEpochDay(from);
}

/** Whole calendar months from `from`'s month to `to`'s month. */
export function monthsBetween(from: PlainDate, to: PlainDate): number {
  return (to.year - from.year) * 12 + (to.month - from.month);
}

/** The first day of the week containing `date`, for weeks that start on `weekStart`. */
export function startOfWeek(date: PlainDate, weekStart: Weekday): PlainDate {
  const offset = (weekday(date) - weekStart + 7) % 7;
  return addDays(date, -offset);
}

/** The next date on or after `date` that falls on `day`. */
export function nextWeekdayOnOrAfter(date: PlainDate, day: Weekday): PlainDate {
  return addDays(date, (day - weekday(date) + 7) % 7);
}

/** The last day of the month containing `date`. */
export function endOfMonth(date: PlainDate): PlainDate {
  return { ...date, day: daysInMonth(date.year, date.month) };
}

/** True when both values are the same calendar date. */
export function sameDate(a: PlainDate, b: PlainDate): boolean {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}
