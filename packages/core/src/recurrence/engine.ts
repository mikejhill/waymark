/** @file Occurrence tests and next-occurrence search for recurrence rules. */

import {
  addDays,
  compareDates,
  daysBetween,
  daysInMonth,
  monthsBetween,
  parseIsoDate,
  startOfWeek,
  weekday,
  type PlainDate,
  type TimeZone,
} from "../dates/index.js";

import type { RecurrenceRule } from "./rule.js";

/** Weeks start on Monday for "every other week" counting. */
const WEEK_START = 1;

/** Search at most this many days ahead for each step of the interval; covers "every 10 years". */
const SEARCH_LIMIT_DAYS = 366 * 12;

/** True when `date` is the configured day of its month, treating -1 as the last day and clamping large days. */
function matchesMonthDay(date: PlainDate, day: number): boolean {
  const last = daysInMonth(date.year, date.month);
  const wanted = day === -1 ? last : Math.min(day, last);
  return date.day === wanted;
}

/** True when `date` is the nth (or last, for -1) given weekday of its month. */
function matchesNthWeekday(
  date: PlainDate,
  n: number,
  wanted: number,
): boolean {
  if (weekday(date) !== wanted) {
    return false;
  }
  if (n === -1) {
    return date.day + 7 > daysInMonth(date.year, date.month);
  }
  return Math.ceil(date.day / 7) === n;
}

/** True when the day-of-month part of a monthly or yearly rule matches. */
function matchesDayPart(
  rule: RecurrenceRule,
  date: PlainDate,
  anchor: PlainDate,
): boolean {
  if (rule.nthWeekday !== null) {
    return matchesNthWeekday(date, rule.nthWeekday.n, rule.nthWeekday.weekday);
  }
  if (rule.monthDays.length === 0) {
    return matchesMonthDay(date, anchor.day);
  }
  return rule.monthDays.some((day) => matchesMonthDay(date, day));
}

/** True when `date` is in an included week and on an included weekday. */
function matchesWeek(
  rule: RecurrenceRule,
  date: PlainDate,
  anchor: PlainDate,
): boolean {
  const weeks =
    daysBetween(
      startOfWeek(anchor, WEEK_START),
      startOfWeek(date, WEEK_START),
    ) / 7;
  const days = rule.weekdays.length === 0 ? [weekday(anchor)] : rule.weekdays;
  return weeks % rule.interval === 0 && days.includes(weekday(date));
}

/** True when `date` is in an included year, month, and day. */
function matchesYear(
  rule: RecurrenceRule,
  date: PlainDate,
  anchor: PlainDate,
): boolean {
  return (
    (date.year - anchor.year) % rule.interval === 0 &&
    date.month === (rule.month ?? anchor.month) &&
    matchesDayPart(rule, date, anchor)
  );
}

/** True when `date` falls on the rule's pattern, ignoring the anchor and until bounds. */
function matchesPattern(
  rule: RecurrenceRule,
  date: PlainDate,
  anchor: PlainDate,
): boolean {
  switch (rule.frequency) {
    case "hour": {
      // Counting from the anchor's midnight, does an occurrence fall within this day?
      const start = daysBetween(anchor, date) * 24;
      return Math.ceil(start / rule.interval) * rule.interval < start + 24;
    }
    case "day":
      return daysBetween(anchor, date) % rule.interval === 0;
    case "week":
      return matchesWeek(rule, date, anchor);
    case "month":
      return (
        monthsBetween(anchor, date) % rule.interval === 0 &&
        matchesDayPart(rule, date, anchor)
      );
    case "year":
      return matchesYear(rule, date, anchor);
  }
}

/** True when `date` is an occurrence of the rule, inside its anchor and until bounds. */
export function isOccurrence(rule: RecurrenceRule, date: PlainDate): boolean {
  const anchor = parseIsoDate(rule.anchor);
  if (compareDates(date, anchor) < 0) {
    return false;
  }
  if (rule.until !== null && compareDates(date, parseIsoDate(rule.until)) > 0) {
    return false;
  }
  return matchesPattern(rule, date, anchor);
}

/**
 * The first occurrence strictly after `after`, or on it when `inclusive` is set.
 * @returns The date, or null when the rule ends first.
 */
export function nextOccurrence(
  rule: RecurrenceRule,
  after: PlainDate,
  inclusive = false,
): PlainDate | null {
  const anchor = parseIsoDate(rule.anchor);
  const until = rule.until === null ? null : parseIsoDate(rule.until);
  const last = addDays(after, SEARCH_LIMIT_DAYS * rule.interval);
  let candidate = inclusive ? after : addDays(after, 1);
  while (compareDates(candidate, last) <= 0) {
    if (until !== null && compareDates(candidate, until) > 0) {
      return null;
    }
    // Long intervals pass whole months at a time, so "every 100 years" stays quick.
    if (!monthMayOccur(rule, candidate, anchor)) {
      candidate = firstOfNextMonth(candidate);
      continue;
    }
    if (isOccurrence(rule, candidate)) {
      return candidate;
    }
    candidate = addDays(candidate, 1);
  }
  return null;
}

/** False when no day of `date`'s month can be an occurrence of a monthly or yearly rule. */
function monthMayOccur(
  rule: RecurrenceRule,
  date: PlainDate,
  anchor: PlainDate,
): boolean {
  switch (rule.frequency) {
    case "month":
      return monthsBetween(anchor, date) % rule.interval === 0;
    case "year":
      return (
        (date.year - anchor.year) % rule.interval === 0 &&
        date.month === (rule.month ?? anchor.month)
      );
    case "hour":
    case "day":
    case "week":
      return true;
  }
}

/** The first day of the month after `date`'s. */
function firstOfNextMonth(date: PlainDate): PlainDate {
  return date.month === 12
    ? { year: date.year + 1, month: 1, day: 1 }
    : { year: date.year, month: date.month + 1, day: 1 };
}

/** The result of advancing a recurring due date. */
export interface Advance {
  readonly date: PlainDate;
  /** Minutes since midnight, for hourly rules that roll the time forward. */
  readonly time: number | null;
  /** For `every!` rules the anchor moves to the completion day. */
  readonly anchor: string;
}

/** When a task is completed, and the time zone its due times are in. */
export interface Completion {
  /** The day it is completed, in its time zone. */
  readonly today: PlainDate;
  /** The instant it is completed, in milliseconds since 1970. */
  readonly at: number;
  readonly zone: TimeZone;
}

/**
 * Where a recurring task goes when it is completed.
 *
 * Schedule-based rules skip occurrences that are already in the past, so an overdue daily
 * task lands on tomorrow, not on another overdue day. Completion-based rules restart from
 * the completion: its day, or for hourly rules its time.
 * @returns The next due date and time, or null when the rule has ended.
 */
export function advance(
  rule: RecurrenceRule,
  due: PlainDate,
  dueTime: number | null,
  completion: Completion,
  anchorText: (date: PlainDate) => string,
): Advance | null {
  if (rule.frequency === "hour") {
    return advanceHourly(rule, due, dueTime, completion);
  }
  const { today } = completion;
  if (rule.basis === "completion") {
    const restarted: RecurrenceRule = { ...rule, anchor: anchorText(today) };
    const date = nextOccurrence(restarted, today);
    return date === null
      ? null
      : { date, time: dueTime, anchor: restarted.anchor };
  }
  const from = compareDates(due, today) >= 0 ? due : today;
  const date = nextOccurrence(rule, from);
  return date === null ? null : { date, time: dueTime, anchor: rule.anchor };
}

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;

/**
 * Advance an hourly rule on the clock, so a change of the clocks neither repeats nor skips an
 * hour. A scheduled rule moves to its first time after the completion; a completion-based one
 * to its interval after the completion.
 */
function advanceHourly(
  rule: RecurrenceRule,
  due: PlainDate,
  dueTime: number | null,
  { at, zone }: Completion,
): Advance | null {
  const step = rule.interval * MS_PER_HOUR;
  let next: number;
  if (rule.basis === "completion") {
    next = Math.floor((at + step) / MS_PER_MINUTE) * MS_PER_MINUTE;
  } else {
    const from = zone.instant(due, dueTime ?? 0);
    next = from + Math.max(1, Math.floor((at - from) / step) + 1) * step;
  }
  let local = zone.local(next);
  // A time that happens twice when the clocks go back is stored as its first; go past it.
  while (zone.instant(local.date, local.minutes) < next) {
    next += Math.ceil(MS_PER_HOUR / step) * step;
    local = zone.local(next);
  }
  if (
    rule.until !== null &&
    compareDates(local.date, parseIsoDate(rule.until)) > 0
  ) {
    return null;
  }
  return { date: local.date, time: local.minutes, anchor: rule.anchor };
}
