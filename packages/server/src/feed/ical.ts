/** @file Writes an account's dated tasks as an iCalendar file (RFC 5545) other calendars can read. */

import {
  InlineText,
  Dates,
  Recurrence,
  TimeOfDay,
  type Due,
  type PlainDate,
  type Task,
  type TimeZone,
} from "@waymark/core";
import { AccountSettings, Planner, type WorkspaceState } from "@waymark/sync";

/** Writes the values and lines of a calendar file. */
class CalendarText {
  /** The longest line the format allows, in bytes, without its line break. */
  static readonly #lineBytes = 75;

  /** Escape text for a property value. */
  static escape(text: string): string {
    return text
      .replaceAll("\\", "\\\\")
      .replaceAll(";", "\\;")
      .replaceAll(",", "\\,")
      .replaceAll(/\r\n|\r|\n/g, "\\n");
  }

  /** Break a long line as the format asks, never inside a character. */
  static fold(line: string): string {
    const parts: string[] = [];
    let part = "";
    let bytes = 0;
    for (const char of line) {
      const size = Buffer.byteLength(char);
      if (bytes + size > CalendarText.#lineBytes) {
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
  static dateValue(date: PlainDate): string {
    return Dates.format(date).replaceAll("-", "");
  }

  /** An instant in UTC as the format writes it: 20261217T143000Z. */
  static instantValue(instant: number): string {
    return new Date(instant).toISOString().replaceAll(/[-:]|\.\d+/g, "");
  }
}

/** What `CalendarWriter` works with. */
export interface CalendarWriterOptions {
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly publicUrl: string | null;
}

/** Writes a workspace's dated tasks as a calendar. */
export class CalendarWriter {
  /** Repeating tasks are written out this many days ahead. */
  static readonly #aheadDays = 90;
  /** How long a timed task without a duration lasts on the calendar. */
  static readonly #defaultMinutes = 30;
  static readonly #msPerMinute = 60_000;

  readonly #state: WorkspaceState;
  readonly #now: Date;
  readonly #publicUrl: string | null;

  constructor({ state, now, publicUrl }: CalendarWriterOptions) {
    this.#state = state;
    this.#now = now;
    this.#publicUrl = publicUrl;
  }

  /** The whole calendar file. */
  write(): string {
    const zone = new AccountSettings(this.#state).timeZone();
    const today = zone.local(this.#now.getTime()).date;
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Waymark//Tasks//EN",
      "CALSCALE:GREGORIAN",
      "X-WR-CALNAME:Waymark",
      "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
      ...[...this.#state.task.values()].flatMap((task) =>
        task.due !== null &&
        new Planner(this.#state).isActive(task) &&
        new Planner(this.#state).isMine(task)
          ? this.#events(task, task.due, today, zone)
          : [],
      ),
      "END:VCALENDAR",
    ];
    return `${lines.map((line) => CalendarText.fold(line)).join("\r\n")}\r\n`;
  }

  /** The task's due date and, for a fixed schedule, the dates it will repeat on. */
  static #datesOf(due: Due, today: PlainDate): PlainDate[] {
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
    const last = Dates.addDays(today, CalendarWriter.#aheadDays);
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
  static #times(
    date: PlainDate,
    due: Due,
    minutes: number | null,
    zone: TimeZone,
  ): string[] {
    if (due.time === null) {
      return [
        `DTSTART;VALUE=DATE:${CalendarText.dateValue(date)}`,
        `DTEND;VALUE=DATE:${CalendarText.dateValue(Dates.addDays(date, 1))}`,
        "TRANSP:TRANSPARENT",
      ];
    }
    const start = zone.instant(date, TimeOfDay.parse(due.time));
    const end =
      start +
      (minutes ?? CalendarWriter.#defaultMinutes) * CalendarWriter.#msPerMinute;
    return [
      `DTSTART:${CalendarText.instantValue(start)}`,
      `DTEND:${CalendarText.instantValue(end)}`,
    ];
  }

  /** One task's events. */
  #events(task: Task, due: Due, today: PlainDate, zone: TimeZone): string[] {
    const project = this.#state.project.get(task.projectId);
    const details = [
      `DTSTAMP:${CalendarText.instantValue(Date.parse(task.updatedAt))}`,
      `SUMMARY:${CalendarText.escape(InlineText.plain(task.title))}`,
      ...(task.description === ""
        ? []
        : [`DESCRIPTION:${CalendarText.escape(task.description)}`]),
      ...(project === undefined
        ? []
        : [`CATEGORIES:${CalendarText.escape(project.name)}`]),
      ...(this.#publicUrl === null
        ? []
        : [`URL:${this.#publicUrl}/?task=${encodeURIComponent(task.id)}`]),
    ];
    return CalendarWriter.#datesOf(due, today).flatMap((date) => [
      "BEGIN:VEVENT",
      `UID:${task.id}-${CalendarText.dateValue(date)}@waymark`,
      ...CalendarWriter.#times(date, due, task.durationMinutes, zone),
      ...details,
      "END:VEVENT",
    ]);
  }
}
