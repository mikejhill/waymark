/** @file Writes an account's dated tasks as an iCalendar file (RFC 5545) other calendars can read. */

import {
  Dates,
  Recurrence,
  TimeOfDay,
  type Due,
  type PlainDate,
  type Task,
  type TimeZone,
} from "@waymark/core";
import { Planner, AccountSettings, type WorkspaceState } from "@waymark/sync";

/** Repeating tasks are written out this many days ahead. */
const AHEAD_DAYS = 90;

/** How long a timed task without a duration lasts on the calendar. */
const DEFAULT_MINUTES = 30;

const MS_PER_MINUTE = 60_000;

/** The longest line the format allows, in bytes, without its line break. */
const LINE_BYTES = 75;

/** Escape text for a property value. */
function escapeText(text: string): string {
  return text
    .replaceAll("\\", "\\\\")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,")
    .replaceAll(/\r\n|\r|\n/g, "\\n");
}

/** Break a long line as the format asks, never inside a character. */
function fold(line: string): string {
  const parts: string[] = [];
  let part = "";
  let bytes = 0;
  for (const char of line) {
    const size = Buffer.byteLength(char);
    if (bytes + size > LINE_BYTES) {
      parts.push(part);
      part = " ";
      bytes = 1;
    }
    part += char;
    bytes += size;
  }
  return [...parts, part].join("\r\n");
}

/** A date as the format writes it: 20261217. */
function dateValue(date: PlainDate): string {
  return Dates.format(date).replaceAll("-", "");
}

/** An instant in UTC as the format writes it: 20261217T143000Z. */
function instantValue(instant: number): string {
  return new Date(instant).toISOString().replaceAll(/[-:]|\.\d+/g, "");
}

/** The task's due date and, for a fixed schedule, the dates it will repeat on. */
function datesOf(due: Due, today: PlainDate): PlainDate[] {
  const first = Dates.parse(due.date);
  const rule = due.recurrence;
  // What follows "every!" and hourly repeats depends on when each one is completed.
  if (
    rule === null ||
    rule.basis === "completion" ||
    rule.frequency === "hour"
  ) {
    return [first];
  }
  const last = Dates.addDays(today, AHEAD_DAYS);
  const dates = [first];
  // Completing an overdue task skips the dates already missed, so they are left out.
  let from = Dates.compare(first, today) < 0 ? today : first;
  for (;;) {
    const next = new Recurrence(rule).next(from);
    if (next === null || Dates.compare(next, last) > 0) {
      return dates;
    }
    dates.push(next);
    from = next;
  }
}

/** When an event starts and ends: whole days, or instants for a timed task. */
function times(
  date: PlainDate,
  due: Due,
  minutes: number | null,
  zone: TimeZone,
): string[] {
  if (due.time === null) {
    return [
      `DTSTART;VALUE=DATE:${dateValue(date)}`,
      `DTEND;VALUE=DATE:${dateValue(Dates.addDays(date, 1))}`,
      "TRANSP:TRANSPARENT",
    ];
  }
  const start = zone.instant(date, TimeOfDay.parse(due.time));
  const end = start + (minutes ?? DEFAULT_MINUTES) * MS_PER_MINUTE;
  return [`DTSTART:${instantValue(start)}`, `DTEND:${instantValue(end)}`];
}

/** One task's events. */
function events(
  task: Task,
  due: Due,
  state: WorkspaceState,
  today: PlainDate,
  zone: TimeZone,
  publicUrl: string | null,
): string[] {
  const project = state.project.get(task.projectId);
  const details = [
    `DTSTAMP:${instantValue(Date.parse(task.updatedAt))}`,
    `SUMMARY:${escapeText(task.title)}`,
    ...(task.description === ""
      ? []
      : [`DESCRIPTION:${escapeText(task.description)}`]),
    ...(project === undefined
      ? []
      : [`CATEGORIES:${escapeText(project.name)}`]),
    ...(publicUrl === null
      ? []
      : [`URL:${publicUrl}/?task=${encodeURIComponent(task.id)}`]),
  ];
  return datesOf(due, today).flatMap((date) => [
    "BEGIN:VEVENT",
    `UID:${task.id}-${dateValue(date)}@waymark`,
    ...times(date, due, task.durationMinutes, zone),
    ...details,
    "END:VEVENT",
  ]);
}

/** The whole calendar file. */
export function writeCalendar(
  state: WorkspaceState,
  now: Date,
  publicUrl: string | null,
): string {
  const zone = new AccountSettings(state).timeZone();
  const today = zone.local(now.getTime()).date;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Waymark//Tasks//EN",
    "CALSCALE:GREGORIAN",
    "X-WR-CALNAME:Waymark",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    ...[...state.task.values()].flatMap((task) =>
      task.due !== null &&
      new Planner(state).isActive(task) &&
      new Planner(state).isMine(task)
        ? events(task, task.due, state, today, zone, publicUrl)
        : [],
    ),
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}
