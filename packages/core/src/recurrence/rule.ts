/** @file The recurrence rule: what "every ..." phrases parse into. */

import type { Weekday } from "../dates/index.js";

/** How often a rule repeats. */
export type Frequency = "hour" | "day" | "week" | "month" | "year";

/** The nth weekday of a month: `n` is 1 to 5, or -1 for the last one. */
export interface NthWeekday {
  readonly n: number;
  readonly weekday: Weekday;
}

/** A repeating schedule. Dates are `YYYY-MM-DD`; the anchor fixes which weeks, months, or years count. */
export interface RecurrenceRule {
  /** `schedule` repeats from the due date (`every`); `completion` from the day it is done (`every!`). */
  readonly basis: "schedule" | "completion";
  readonly frequency: Frequency;
  readonly interval: number;
  /** For weekly rules: the weekdays that occur. Empty means the anchor's weekday. */
  readonly weekdays: readonly Weekday[];
  /** For monthly and yearly rules: days of the month; -1 is the last day. Empty means the anchor's day. */
  readonly monthDays: readonly number[];
  /** For monthly rules: the nth weekday instead of a day of the month. */
  readonly nthWeekday: NthWeekday | null;
  /** For yearly rules: the month, 1 to 12. Null means the anchor's month. */
  readonly month: number | null;
  /** The first date the rule may produce, and the date intervals count from. */
  readonly anchor: string;
  /** The last date the rule may produce, or null for no end. */
  readonly until: string | null;
}
