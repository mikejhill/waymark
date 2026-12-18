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
} from "../dates/index.js";

import type { RecurrenceRule } from "./rule.js";

/** Weeks start on Monday for "every other week" counting. */
const WEEK_START = 1;

/** Search at most this many days ahead; covers "every 10 years" with room to spare. */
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
    case "hour":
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
  let candidate = inclusive ? after : addDays(after, 1);
  for (let step = 0; step < SEARCH_LIMIT_DAYS * rule.interval; step++) {
    if (isOccurrence(rule, candidate)) {
      return candidate;
    }
    if (
      rule.until !== null &&
      compareDates(candidate, parseIsoDate(rule.until)) > 0
    ) {
      return null;
    }
    candidate = addDays(candidate, 1);
  }
  return null;
}

/** The result of advancing a recurring due date. */
export interface Advance {
  readonly date: PlainDate;
  /** Minutes since midnight, for hourly rules that roll the time forward. */
  readonly time: number | null;
  /** For `every!` rules the anchor moves to the completion day. */
  readonly anchor: string;
}

/**
 * Where a recurring task goes when it is completed.
 *
 * Schedule-based rules skip occurrences that are already in the past, so an overdue daily
 * task lands on tomorrow, not on another overdue day. Completion-based rules restart from
 * `today`.
 * @returns The next due date and time, or null when the rule has ended.
 */
export function advance(
  rule: RecurrenceRule,
  due: PlainDate,
  dueTime: number | null,
  today: PlainDate,
  anchorText: (date: PlainDate) => string,
): Advance | null {
  if (rule.frequency === "hour") {
    return advanceHourly(rule, due, dueTime);
  }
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

/** Advance an hourly rule by its interval, rolling over midnight. */
function advanceHourly(
  rule: RecurrenceRule,
  due: PlainDate,
  dueTime: number | null,
): Advance | null {
  const total = (dueTime ?? 0) + rule.interval * 60;
  const date = addDays(due, Math.floor(total / 1440));
  if (rule.until !== null && compareDates(date, parseIsoDate(rule.until)) > 0) {
    return null;
  }
  return { date, time: total % 1440, anchor: rule.anchor };
}
