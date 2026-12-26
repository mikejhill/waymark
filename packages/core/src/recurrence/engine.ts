/** @file Occurrence tests and next-occurrence search for recurrence rules. */

import { Dates, type PlainDate, type TimeZone } from "../dates/index.ts";
import type { RecurrenceRule } from "./rule.ts";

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

/** Finds the dates that a repeating rule falls on. */
export class Recurrence {
  /** Weeks start on Monday for "every other week" counting. */
  static readonly #weekStart = 1;
  /** Search at most this many days ahead for each step of the interval; covers "every 10 years". */
  static readonly #searchLimitDays = 366 * 12;
  static readonly #msPerMinute = 60_000;
  static readonly #msPerHour = 3_600_000;

  readonly #rule: RecurrenceRule;
  readonly #anchor: PlainDate;

  constructor(rule: RecurrenceRule) {
    this.#rule = rule;
    this.#anchor = Dates.parse(rule.anchor);
  }

  /** True when `date` is an occurrence of the rule, inside its anchor and until bounds. */
  isOccurrence(date: PlainDate): boolean {
    if (Dates.compare(date, this.#anchor) < 0) {
      return false;
    }
    if (
      this.#rule.until !== null &&
      Dates.compare(date, Dates.parse(this.#rule.until)) > 0
    ) {
      return false;
    }
    return this.#matchesPattern(date);
  }

  /**
   * The first occurrence strictly after `after`, or on it when `inclusive` is set.
   * @returns The date, or null when the rule ends first.
   */
  next(after: PlainDate, inclusive = false): PlainDate | null {
    const until =
      this.#rule.until === null ? null : Dates.parse(this.#rule.until);
    const last = Dates.addDays(
      after,
      Recurrence.#searchLimitDays * this.#rule.interval,
    );
    let candidate = inclusive ? after : Dates.addDays(after, 1);
    while (Dates.compare(candidate, last) <= 0) {
      if (until !== null && Dates.compare(candidate, until) > 0) {
        return null;
      }
      // Long intervals pass whole months at a time, so "every 100 years" stays quick.
      if (!this.#monthMayOccur(candidate)) {
        candidate = Recurrence.#firstOfNextMonth(candidate);
        continue;
      }
      if (this.isOccurrence(candidate)) {
        return candidate;
      }
      candidate = Dates.addDays(candidate, 1);
    }
    return null;
  }

  /**
   * Where a recurring task goes when it is completed.
   *
   * Schedule-based rules skip occurrences that are already in the past, so an overdue daily
   * task lands on tomorrow, not on another overdue day. Completion-based rules restart from
   * the completion: its day, or for hourly rules its time.
   * @returns The next due date and time, or null when the rule has ended.
   */
  advance(
    due: PlainDate,
    dueTime: number | null,
    completion: Completion,
  ): Advance | null {
    if (this.#rule.frequency === "hour") {
      return this.#advanceHourly(due, dueTime, completion);
    }
    const { today } = completion;
    if (this.#rule.basis === "completion") {
      const restarted: RecurrenceRule = {
        ...this.#rule,
        anchor: Dates.format(today),
      };
      const date = new Recurrence(restarted).next(today);
      return date === null
        ? null
        : { date, time: dueTime, anchor: restarted.anchor };
    }
    const from = Dates.compare(due, today) >= 0 ? due : today;
    const date = this.next(from);
    return date === null
      ? null
      : { date, time: dueTime, anchor: this.#rule.anchor };
  }

  /** True when `date` is the configured day of its month, treating -1 as the last day and clamping large days. */
  static #matchesMonthDay(date: PlainDate, day: number): boolean {
    const last = Dates.daysInMonth(date.year, date.month);
    const wanted = day === -1 ? last : Math.min(day, last);
    return date.day === wanted;
  }

  /** True when `date` is the nth (or last, for -1) given weekday of its month. */
  static #matchesNthWeekday(
    date: PlainDate,
    n: number,
    wanted: number,
  ): boolean {
    if (Dates.weekday(date) !== wanted) {
      return false;
    }
    if (n === -1) {
      return date.day + 7 > Dates.daysInMonth(date.year, date.month);
    }
    return Math.ceil(date.day / 7) === n;
  }

  /** True when the day-of-month part of a monthly or yearly rule matches. */
  #matchesDayPart(date: PlainDate): boolean {
    if (this.#rule.nthWeekday !== null) {
      return Recurrence.#matchesNthWeekday(
        date,
        this.#rule.nthWeekday.n,
        this.#rule.nthWeekday.weekday,
      );
    }
    if (this.#rule.monthDays.length === 0) {
      return Recurrence.#matchesMonthDay(date, this.#anchor.day);
    }
    return this.#rule.monthDays.some((day) =>
      Recurrence.#matchesMonthDay(date, day),
    );
  }

  /** True when `date` is in an included week and on an included weekday. */
  #matchesWeek(date: PlainDate): boolean {
    const weeks =
      Dates.daysBetween(
        Dates.startOfWeek(this.#anchor, Recurrence.#weekStart),
        Dates.startOfWeek(date, Recurrence.#weekStart),
      ) / 7;
    const days =
      this.#rule.weekdays.length === 0
        ? [Dates.weekday(this.#anchor)]
        : this.#rule.weekdays;
    return (
      weeks % this.#rule.interval === 0 && days.includes(Dates.weekday(date))
    );
  }

  /** True when `date` is in an included year, month, and day. */
  #matchesYear(date: PlainDate): boolean {
    return (
      (date.year - this.#anchor.year) % this.#rule.interval === 0 &&
      date.month === (this.#rule.month ?? this.#anchor.month) &&
      this.#matchesDayPart(date)
    );
  }

  /** True when `date` falls on the rule's pattern, ignoring the anchor and until bounds. */
  #matchesPattern(date: PlainDate): boolean {
    switch (this.#rule.frequency) {
      case "hour": {
        // Counting from the anchor's midnight, does an occurrence fall within this day?
        const start = Dates.daysBetween(this.#anchor, date) * 24;
        return (
          Math.ceil(start / this.#rule.interval) * this.#rule.interval <
          start + 24
        );
      }
      case "day":
        return (
          Dates.daysBetween(this.#anchor, date) % this.#rule.interval === 0
        );
      case "week":
        return this.#matchesWeek(date);
      case "month":
        return (
          Dates.monthsBetween(this.#anchor, date) % this.#rule.interval === 0 &&
          this.#matchesDayPart(date)
        );
      case "year":
        return this.#matchesYear(date);
    }
  }

  /** False when no day of `date`'s month can be an occurrence of a monthly or yearly rule. */
  #monthMayOccur(date: PlainDate): boolean {
    switch (this.#rule.frequency) {
      case "month":
        return (
          Dates.monthsBetween(this.#anchor, date) % this.#rule.interval === 0
        );
      case "year":
        return (
          (date.year - this.#anchor.year) % this.#rule.interval === 0 &&
          date.month === (this.#rule.month ?? this.#anchor.month)
        );
      case "hour":
      case "day":
      case "week":
        return true;
    }
  }

  /** The first day of the month after `date`'s. */
  static #firstOfNextMonth(date: PlainDate): PlainDate {
    return date.month === 12
      ? { year: date.year + 1, month: 1, day: 1 }
      : { year: date.year, month: date.month + 1, day: 1 };
  }

  /**
   * Advance an hourly rule on the clock, so a change of the clocks neither repeats nor skips an
   * hour. A scheduled rule moves to its first time after the completion; a completion-based one
   * to its interval after the completion.
   */
  #advanceHourly(
    due: PlainDate,
    dueTime: number | null,
    { at, zone }: Completion,
  ): Advance | null {
    const step = this.#rule.interval * Recurrence.#msPerHour;
    let next: number;
    if (this.#rule.basis === "completion") {
      next =
        Math.floor((at + step) / Recurrence.#msPerMinute) *
        Recurrence.#msPerMinute;
    } else {
      const from = zone.instant(due, dueTime ?? 0);
      next = from + Math.max(1, Math.floor((at - from) / step) + 1) * step;
    }
    let local = zone.local(next);
    // A time that happens twice when the clocks go back is stored as its first; go past it.
    while (zone.instant(local.date, local.minutes) < next) {
      next += Math.ceil(Recurrence.#msPerHour / step) * step;
      local = zone.local(next);
    }
    if (
      this.#rule.until !== null &&
      Dates.compare(local.date, Dates.parse(this.#rule.until)) > 0
    ) {
      return null;
    }
    return { date: local.date, time: local.minutes, anchor: this.#rule.anchor };
  }
}
