/** @file When a task's reminders go off. */

import {
  addDays,
  compareDates,
  parseIsoDate,
  parseTime,
  type PlainDate,
  type TimeZone,
} from "../dates/index.js";
import type { Due, Reminder, Task } from "../model/index.js";
import { isOccurrence, type RecurrenceRule } from "../recurrence/index.js";

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;

/** A span of time: after `after`, up to and including `until`, in milliseconds since 1970. */
export interface TimeSpan {
  readonly after: number;
  readonly until: number;
}

/**
 * The reminders that apply to a task: its own, or the automatic one for a task with a time
 * and no reminders of its own.
 * @param automatic - Minutes before the due time, or null for no automatic reminder.
 */
export function remindersOf(
  task: Task,
  automatic: number | null,
): readonly Reminder[] {
  const own = task.reminders ?? [];
  if (own.length > 0 || automatic === null) {
    return own;
  }
  return [{ kind: "before", minutes: automatic }];
}

/** Whether an instant is inside a span. */
function inside(span: TimeSpan, instant: number): boolean {
  return instant > span.after && instant <= span.until;
}

/** The instant of a due date with a time; null without a time. */
function dueInstant(due: Due | null, zone: TimeZone): number | null {
  return due === null || due.time === null
    ? null
    : zone.instant(parseIsoDate(due.date), parseTime(due.time));
}

/** The instants an hourly rule produces inside a span, counted from its first one. */
function hourly(
  rule: RecurrenceRule,
  first: number,
  span: TimeSpan,
  zone: TimeZone,
): number[] {
  const step = rule.interval * MS_PER_HOUR;
  const skipped = Math.max(0, Math.floor((span.after - first) / step) + 1);
  const instants: number[] = [];
  for (let at = first + skipped * step; at <= span.until; at += step) {
    const ended =
      rule.until !== null &&
      compareDates(zone.local(at).date, parseIsoDate(rule.until)) > 0;
    if (ended) {
      break;
    }
    instants.push(at);
  }
  return instants;
}

/** The instants a daily or rarer rule produces inside a span, all at one time of day. */
function daily(
  rule: RecurrenceRule,
  minutes: number,
  span: TimeSpan,
  zone: TimeZone,
): number[] {
  const last = addDays(zone.local(span.until).date, 1);
  const instants: number[] = [];
  for (
    let day: PlainDate = addDays(zone.local(span.after).date, -1);
    compareDates(day, last) <= 0;
    day = addDays(day, 1)
  ) {
    const at = zone.instant(day, minutes);
    if (inside(span, at) && isOccurrence(rule, day)) {
      instants.push(at);
    }
  }
  return instants;
}

/** The instants one reminder goes off inside a span. */
function instantsOf(
  reminder: Reminder,
  task: Task,
  span: TimeSpan,
  zone: TimeZone,
): number[] {
  if (reminder.kind === "before") {
    const due = dueInstant(task.due, zone);
    const at = due === null ? null : due - reminder.minutes * MS_PER_MINUTE;
    return at !== null && inside(span, at) ? [at] : [];
  }
  const { due } = reminder;
  const first = dueInstant(due, zone);
  if (first === null) {
    return [];
  }
  if (due.recurrence === null) {
    return inside(span, first) ? [first] : [];
  }
  return due.recurrence.frequency === "hour"
    ? hourly(due.recurrence, first, span, zone)
    : daily(due.recurrence, parseTime(due.time ?? "00:00"), span, zone);
}

/**
 * The instants a task's reminders go off inside a span, earliest first, without repeats.
 * @param automatic - Minutes before the due time for tasks without their own reminders, or null.
 */
export function reminderTimes(
  task: Task,
  automatic: number | null,
  span: TimeSpan,
  zone: TimeZone,
): number[] {
  const instants = remindersOf(task, automatic).flatMap((reminder) =>
    instantsOf(reminder, task, span, zone),
  );
  return [...new Set(instants)].sort((a, b) => a - b);
}
