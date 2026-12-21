/** @file The inverse of the parser: write a task as one line that parses back to the same task (P8). */

import {
  formatTimeShort,
  parseIsoDate,
  parseTime,
  type PlainDate,
} from "../dates/index.js";
import type { Due, Priority, Reminder } from "../model/index.js";
import type { RecurrenceRule } from "../recurrence/index.js";

import {
  parseTaskLine,
  type LineContext,
  type TokenKind,
} from "./task-line.js";

const MONTHS = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** The task fields that have a text form. */
export interface LineFields {
  readonly title: string;
  readonly priority: Priority;
  readonly projectName: string | null;
  readonly sectionName: string | null;
  readonly labels: readonly string[];
  readonly assigneeName?: string | null | undefined;
  readonly due: Due | null;
  readonly deadline: string | null;
  readonly durationMinutes: number | null;
  readonly reminders: readonly Reminder[];
  readonly uncompletable: boolean;
}

/** Write a date as `jan 27 2027`, which the parser reads back without ambiguity. */
export function formatDateText(date: PlainDate): string {
  return `${MONTHS[date.month - 1] ?? ""} ${String(date.day)} ${String(date.year)}`;
}

/** Write an ordinal: 1st, 2nd, 3rd, 4th, 11th, 22nd. */
function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${String(n)}${suffix}`;
}

/** Write "1 day" or "3 days". */
function count(n: number, unit: string): string {
  return n === 1 ? unit : `${String(n)} ${unit}s`;
}

/** The distinct weekdays of a rule, in week order. */
function weekdaysOf(rule: RecurrenceRule): number[] {
  return [...new Set(rule.weekdays)].sort((a, b) => a - b);
}

/** Write the weekly part of a rule. */
function weeklyPattern(rule: RecurrenceRule): string {
  const days = weekdaysOf(rule);
  if (days.length === 0) {
    return count(rule.interval, "week");
  }
  const names = days.map((day) => WEEKDAYS[day] ?? "").join(", ");
  if (rule.interval > 1) {
    return `${count(rule.interval, "week")} on ${names}`;
  }
  if (days.join(",") === "1,2,3,4,5") {
    return "weekday";
  }
  return days.join(",") === "0,6" ? "weekend" : names;
}

/**
 * The days of the month a monthly rule names, or null when the due date implies them. A
 * rule anchored on the 31st names its day once a shorter month has moved the due date.
 */
function monthDaysText(
  rule: RecurrenceRule,
  anchor: PlainDate,
  due: PlainDate,
): string | null {
  if (rule.nthWeekday !== null) {
    const n = rule.nthWeekday.n === -1 ? "last" : ordinal(rule.nthWeekday.n);
    return `${n} ${WEEKDAYS[rule.nthWeekday.weekday] ?? ""}`;
  }
  if (rule.monthDays.length === 0) {
    return anchor.day === due.day ? null : ordinal(anchor.day);
  }
  return [...new Set(rule.monthDays)]
    .map((day) => (day === -1 ? "last day" : ordinal(day)))
    .join(", ");
}

/** Write the monthly part of a rule. */
function monthlyPattern(
  rule: RecurrenceRule,
  anchor: PlainDate,
  due: PlainDate,
): string {
  const days = monthDaysText(rule, anchor, due);
  if (days === null) {
    return count(rule.interval, "month");
  }
  return rule.interval > 1
    ? `${count(rule.interval, "month")} on the ${days}`
    : days;
}

/** Write the yearly part of a rule, taking the month and day the anchor implies. */
function yearlyPattern(
  rule: RecurrenceRule,
  anchor: PlainDate,
  due: PlainDate,
): string {
  const month = rule.month ?? anchor.month;
  const day = rule.monthDays[0] ?? anchor.day;
  const date = `${MONTHS[month - 1] ?? ""} ${String(day)}`;
  if (rule.interval === 1) {
    return date;
  }
  const implied =
    rule.month === null &&
    rule.monthDays.length === 0 &&
    due.month === month &&
    due.day === day;
  const years = count(rule.interval, "year");
  return implied ? years : `${years} on ${date}`;
}

/** Write the pattern part of a rule: `3 days`, `mon, fri`, `2nd tue`, `jan 27`. */
function pattern(rule: RecurrenceRule, due: PlainDate): string {
  // A rule repeating from completion restarts from the day it is done, so the due date says it all.
  const anchor = rule.basis === "completion" ? due : parseIsoDate(rule.anchor);
  switch (rule.frequency) {
    case "hour":
      return count(rule.interval, "hour");
    case "day":
      return count(rule.interval, "day");
    case "week":
      return weeklyPattern(rule);
    case "month":
      return monthlyPattern(rule, anchor, due);
    case "year":
      return yearlyPattern(rule, anchor, due);
  }
}

/** Write when a due repeats, without its time, start, or end: `every mon, fri`. */
export function recurrencePhrase(rule: RecurrenceRule, due: Due): string {
  const lead = rule.basis === "completion" ? "every!" : "every";
  return `${lead} ${pattern(rule, parseIsoDate(due.date))}`;
}

/** Write a recurring due as `every mon, fri at 9am starting jan 5 2027 until jun 1 2027`. */
export function formatRecurrence(rule: RecurrenceRule, due: Due): string {
  const date = parseIsoDate(due.date);
  const parts = [recurrencePhrase(rule, due)];
  if (due.time !== null) {
    parts.push(`at ${formatTimeShort(parseTime(due.time))}`);
  }
  parts.push(`starting ${formatDateText(date)}`);
  if (rule.until !== null) {
    parts.push(`until ${formatDateText(parseIsoDate(rule.until))}`);
  }
  return parts.join(" ");
}

/** Write a due in its canonical text form. */
export function formatDue(due: Due): string {
  if (due.recurrence !== null) {
    return formatRecurrence(due.recurrence, due);
  }
  const date = formatDateText(parseIsoDate(due.date));
  return due.time === null
    ? date
    : `${date} at ${formatTimeShort(parseTime(due.time))}`;
}

/**
 * The phrase the user typed when it still means the same date and time today ("tomorrow 9am"),
 * otherwise the canonical absolute form, so the line keeps meaning the same thing (P8).
 */
export function dueText(due: Due, context: LineContext): string {
  if (due.recurrence !== null || due.text.trim() === "") {
    return formatDue(due);
  }
  const again = parseTaskLine(due.text, {
    ...context,
    projects: [],
    sections: new Map(),
    people: undefined,
    disabled: [],
  });
  const same =
    again.title === "" &&
    again.tokens.length === 1 &&
    again.due?.date === due.date &&
    again.due.time === due.time;
  return same ? due.text : formatDue(due);
}

/** Write minutes as `45m`, `2h`, or `1h30m`. */
function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return `${String(rest)}m`;
  }
  return rest === 0 ? `${String(hours)}h` : `${String(hours)}h${String(rest)}m`;
}

/** Write a duration as `for 45m`, `for 2h`, or `for 1h30m`. */
export function formatDuration(minutes: number): string {
  return `for ${formatMinutes(minutes)}`;
}

/** Write a reminder as `!30m` or `!jan 5 2027 at 9am`. */
export function formatReminder(
  reminder: Reminder,
  writeDue: (due: Due) => string = formatDue,
): string {
  return reminder.kind === "before"
    ? `!${formatMinutes(reminder.minutes)}`
    : `!${writeDue(reminder.due)}`;
}

/**
 * Escape title words the parser would otherwise read as tokens, so the title survives a round
 * trip. With `kinds`, words that make other tokens are left to be read.
 */
export function escapeTitle(
  title: string,
  context: LineContext,
  kinds?: ReadonlySet<TokenKind>,
): string {
  // The parser drops one backslash from the start of a word, so one that belongs there is doubled.
  const kept = title.replace(/(^|\s)\\(?=\S)/g, "$1\\\\");
  let escaped = kept.startsWith("* ") ? `\\${kept}` : kept;
  for (let attempt = 0; attempt < 20; attempt++) {
    const token = parseTaskLine(escaped, context).tokens.find(
      ({ kind }) => kinds?.has(kind) ?? true,
    );
    if (token === undefined) {
      return escaped;
    }
    escaped = `${escaped.slice(0, token.start)}\\${escaped.slice(token.start)}`;
  }
  return escaped;
}

/** A name after its sigil, or nothing. */
function named(sigil: string, name: string | null): string[] {
  return name === null ? [] : [`${sigil}${name}`];
}

/** How a line writes its dates. */
export interface DateWording {
  /** A due date, and the time of a reminder. */
  readonly due: (due: Due) => string;
  /** A day, such as a deadline. */
  readonly date: (date: string) => string;
}

/** The usual wording: what the user typed while it still means the same, or the full date. */
function usualWording(context: LineContext | undefined): DateWording {
  return {
    due: (due) =>
      context === undefined ? formatDue(due) : dueText(due, context),
    date: (date) => formatDateText(parseIsoDate(date)),
  };
}

/**
 * Write a task as one line. With a context, title words that would parse as tokens are
 * escaped with a backslash so the line parses back to the same task.
 */
export function formatTaskLine(
  fields: LineFields,
  context?: LineContext,
  wording?: DateWording,
): string {
  const { due, date } = wording ?? usualWording(context);
  const parts: string[] = [];
  if (fields.uncompletable) {
    parts.push("*");
  }
  parts.push(
    context === undefined ? fields.title : escapeTitle(fields.title, context),
  );
  if (fields.due !== null) {
    parts.push(due(fields.due));
  }
  if (fields.deadline !== null) {
    parts.push(`{${date(fields.deadline)}}`);
  }
  if (fields.durationMinutes !== null) {
    parts.push(formatDuration(fields.durationMinutes));
  }
  parts.push(
    ...fields.reminders.map((reminder) =>
      // Reminders keep the full date unless the line has its own wording.
      formatReminder(reminder, wording?.due),
    ),
  );
  if (fields.priority !== 4) {
    parts.push(`p${String(fields.priority)}`);
  }
  parts.push(
    ...named("#", fields.projectName),
    ...named("/", fields.sectionName),
    ...named("+", fields.assigneeName ?? null),
    ...fields.labels.map((label) => `@${label}`),
  );
  return parts.join(" ");
}
