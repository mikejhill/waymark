/** @file How something repeats, in words. */

import {
  DatePattern,
  Dates,
  type RecurrenceRule,
  type Weekday,
} from "@waymark/core";

import type { DateText } from "./date-text.ts";

/** Says how something repeats. */
export class RepeatText {
  /** The weekdays, Monday first. */
  static readonly weekdays: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 0];

  /** The weekdays of a working week. */
  static readonly workdays: readonly Weekday[] = [1, 2, 3, 4, 5];

  /** A weekday's name: "Friday", or "Fri". */
  static dayName(day: Weekday, length: "long" | "short" = "long"): string {
    // January 1, 2023 was a Sunday.
    return DatePattern.weekdayName(
      { year: 2023, month: 1, day: day + 1 },
      length,
    );
  }

  /** A rule with what its first day implies written out, so that it says the same whatever the date. */
  static spelledOut(rule: RecurrenceRule): RecurrenceRule {
    const { weekdays, monthDays, month } = rule;
    return {
      ...rule,
      ...RepeatText.#impliedDays(rule),
      ...(weekdays.length > 0 ? { weekdays } : {}),
      ...(monthDays.length > 0 ? { monthDays } : {}),
      ...(month === null ? {} : { month }),
    };
  }

  /** How a rule reads: "every 2 weeks on Monday and Friday until Jun 1, 2027". */
  static of(rule: RecurrenceRule, dates: DateText): string {
    const full = RepeatText.spelledOut(rule);
    const { interval, frequency, basis, until } = full;
    const every =
      interval === 1
        ? `every ${frequency}`
        : `every ${String(interval)} ${frequency}s`;
    const text = RepeatText.#isWorkdays(full)
      ? "every weekday"
      : `${every}${RepeatText.#daysText(full)}`;
    const from =
      basis === "completion" ? ", counted from the day it is completed" : "";
    const end =
      until === null ? "" : ` until ${dates.full(Dates.parse(until))}`;
    return `${text}${end}${from}`;
  }

  /** A place in a row: "1st", "22nd". */
  static #nth(n: number): string {
    const teen = n % 100 >= 11 && n % 100 <= 13;
    const ending = teen ? undefined : ["th", "st", "nd", "rd"][n % 10];
    return `${String(n)}${ending ?? "th"}`;
  }

  /** Words in a row: "Mon, Wed, and Fri". */
  static #listed(words: readonly string[]): string {
    return words.length < 3
      ? words.join(" and ")
      : `${words.slice(0, -1).join(", ")}, and ${words.at(-1) ?? ""}`;
  }

  /** The days a rule falls on, taken from its first day where it names none. */
  static #impliedDays(rule: RecurrenceRule): Partial<RecurrenceRule> {
    const from = Dates.parse(rule.anchor);
    switch (rule.frequency) {
      case "hour":
      case "day":
        return {};
      case "week":
        return { weekdays: [Dates.weekday(from)] };
      case "month":
        return rule.nthWeekday === null ? { monthDays: [from.day] } : {};
      case "year":
        return { month: from.month, monthDays: [from.day] };
    }
  }

  /** The days a weekly rule falls on. */
  static #weeklyText(rule: RecurrenceRule): string {
    const days = RepeatText.weekdays.filter((day) =>
      rule.weekdays.includes(day),
    );
    return ` on ${RepeatText.#listed(days.map((day) => RepeatText.dayName(day)))}`;
  }

  /** The days a monthly rule falls on. */
  static #monthlyText(rule: RecurrenceRule): string {
    if (rule.nthWeekday !== null) {
      const { n, weekday: day } = rule.nthWeekday;
      return ` on the ${n === -1 ? "last" : RepeatText.#nth(n)} ${RepeatText.dayName(day)}`;
    }
    const days = rule.monthDays.map((day) =>
      day === -1 ? "last day" : RepeatText.#nth(day),
    );
    return ` on the ${RepeatText.#listed(days)}`;
  }

  /** The day a yearly rule falls on. */
  static #yearlyText(rule: RecurrenceRule): string {
    const month = DatePattern.monthName(
      { year: 2024, month: rule.month ?? 1, day: 1 },
      "short",
    );
    return ` on ${month} ${String(rule.monthDays[0] ?? 1)}`;
  }

  /** The days a rule falls on. */
  static #daysText(rule: RecurrenceRule): string {
    switch (rule.frequency) {
      case "hour":
      case "day":
        return "";
      case "week":
        return RepeatText.#weeklyText(rule);
      case "month":
        return RepeatText.#monthlyText(rule);
      case "year":
        return RepeatText.#yearlyText(rule);
    }
  }

  /** Whether a rule is every day of the working week. */
  static #isWorkdays(rule: RecurrenceRule): boolean {
    return (
      rule.frequency === "week" &&
      rule.interval === 1 &&
      RepeatText.weekdays
        .filter((day) => rule.weekdays.includes(day))
        .join("") === RepeatText.workdays.join("")
    );
  }
}
