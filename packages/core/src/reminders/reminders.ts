/** @file When a task's reminders go off. */

import {
  Dates,
  TimeOfDay,
  type PlainDate,
  type TimeZone,
} from "../dates/index.ts";
import type { Due, Reminder, Task } from "../model/index.ts";
import { Recurrence, type RecurrenceRule } from "../recurrence/index.ts";

/** A span of time: after `after`, up to and including `until`, in milliseconds since 1970. */
export interface TimeSpan {
  readonly after: number;
  readonly until: number;
}

/** Works out when reminders go off inside a span of time. */
export class ReminderTimes {
  static readonly #msPerMinute = 60_000;
  static readonly #msPerHour = 3_600_000;

  readonly #span: TimeSpan;
  readonly #zone: TimeZone;

  constructor(span: TimeSpan, zone: TimeZone) {
    this.#span = span;
    this.#zone = zone;
  }

  /**
   * The reminders that apply to a task: its own, or the automatic one for a task with a time
   * and no reminders of its own.
   * @param task - The task with its due date and reminders.
   * @param automatic - Minutes before the due time, or null for no automatic reminder.
   */
  static remindersOf(
    task: Task,
    automatic: number | null,
  ): readonly Reminder[] {
    const own = task.reminders ?? [];
    if (own.length > 0 || automatic === null) {
      return own;
    }
    return [{ kind: "before", minutes: automatic }];
  }

  /**
   * The instants a task's reminders go off inside a span, earliest first, without repeats.
   * @param task - The task with its due date and reminders.
   * @param automatic - Minutes before the due time for tasks without their own reminders, or null.
   */
  of(task: Task, automatic: number | null): number[] {
    const instants = ReminderTimes.remindersOf(task, automatic).flatMap(
      (reminder) => this.#instantsOf(reminder, task),
    );
    return [...new Set(instants)].sort((a, b) => a - b);
  }

  /** Whether an instant is inside a span. */
  #inside(instant: number): boolean {
    return instant > this.#span.after && instant <= this.#span.until;
  }

  /** The instant of a due date with a time; null without a time. */
  #dueInstant(due: Due | null): number | null {
    return due === null || due.time === null
      ? null
      : this.#zone.instant(Dates.parse(due.date), TimeOfDay.parse(due.time));
  }

  /** The instants an hourly rule produces inside a span, counted from its first one. */
  #hourly(rule: RecurrenceRule, first: number): number[] {
    const step = rule.interval * ReminderTimes.#msPerHour;
    const skipped = Math.max(
      0,
      Math.floor((this.#span.after - first) / step) + 1,
    );
    const instants: number[] = [];
    for (let at = first + skipped * step; at <= this.#span.until; at += step) {
      const ended =
        rule.until !== null &&
        Dates.compare(this.#zone.local(at).date, Dates.parse(rule.until)) > 0;
      if (ended) {
        break;
      }
      instants.push(at);
    }
    return instants;
  }

  /** The instants a daily or rarer rule produces inside a span, all at one time of day. */
  #daily(rule: RecurrenceRule, minutes: number): number[] {
    const last = Dates.addDays(this.#zone.local(this.#span.until).date, 1);
    const instants: number[] = [];
    for (
      let day: PlainDate = Dates.addDays(
        this.#zone.local(this.#span.after).date,
        -1,
      );
      Dates.compare(day, last) <= 0;
      day = Dates.addDays(day, 1)
    ) {
      const at = this.#zone.instant(day, minutes);
      if (this.#inside(at) && new Recurrence(rule).isOccurrence(day)) {
        instants.push(at);
      }
    }
    return instants;
  }

  /** The instants one reminder goes off inside a span. */
  #instantsOf(reminder: Reminder, task: Task): number[] {
    if (reminder.kind === "before") {
      const due = this.#dueInstant(task.due);
      const at =
        due === null
          ? null
          : due - reminder.minutes * ReminderTimes.#msPerMinute;
      return at !== null && this.#inside(at) ? [at] : [];
    }
    const { due } = reminder;
    const first = this.#dueInstant(due);
    if (first === null) {
      return [];
    }
    if (due.recurrence === null) {
      return this.#inside(first) ? [first] : [];
    }
    return due.recurrence.frequency === "hour"
      ? this.#hourly(due.recurrence, first)
      : this.#daily(due.recurrence, TimeOfDay.parse(due.time ?? "00:00"));
  }
}
