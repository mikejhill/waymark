/** @file How a task repeats: the usual choices, a rule put together from parts, and how each reads (P1). */

import {
  Dates,
  Recurrence,
  type Due,
  type PlainDate,
  type RecurrenceRule,
} from "@waymark/core";

import { RepeatText } from "./repeat-text.ts";

/** Makes and compares rules for repeating. */
export class RepeatRules {
  /** The repeats that are picked most, for a task on a day. */
  static usual(date: string): RecurrenceRule[] {
    return [
      RepeatRules.#ruleFrom(date, { frequency: "day" }),
      RepeatRules.#ruleFrom(date, {
        frequency: "week",
        weekdays: RepeatText.workdays,
      }),
      RepeatRules.#ruleFrom(date, { frequency: "week" }),
      RepeatRules.#ruleFrom(date, { frequency: "month" }),
      RepeatRules.#ruleFrom(date, { frequency: "year" }),
    ].map((rule) => RepeatText.spelledOut(rule));
  }

  /** Whether two rules repeat alike, whenever each began. */
  static areSame(a: RecurrenceRule, b: RecurrenceRule): boolean {
    const key = (rule: RecurrenceRule): string => {
      const { basis, frequency, interval, weekdays, monthDays, ...rest } =
        RepeatText.spelledOut(rule);
      const { nthWeekday, month, until } = rest;
      return JSON.stringify([
        [basis, frequency, interval, month, until],
        [...weekdays].sort((x, y) => x - y),
        [...monthDays].sort((x, y) => x - y),
        nthWeekday === null ? null : [nthWeekday.n, nthWeekday.weekday],
      ]);
    };
    return key(a) === key(b);
  }

  /** The days a monthly rule can fall on, going by one day: its number, its weekday, or the month's last. */
  static monthlyChoices(
    date: PlainDate,
  ): Pick<RecurrenceRule, "monthDays" | "nthWeekday">[] {
    const day = Dates.weekday(date);
    const n = Math.ceil(date.day / 7);
    return [
      { monthDays: [date.day], nthWeekday: null },
      // A fifth one is not in every month, so the last is meant.
      { monthDays: [], nthWeekday: { n: n === 5 ? -1 : n, weekday: day } },
      { monthDays: [-1], nthWeekday: null },
    ];
  }

  /** A rule with another frequency, or a new one, falling on the days its date implies. */
  static withFrequency(
    rule: RecurrenceRule | null,
    frequency: RecurrenceRule["frequency"],
    date: string,
  ): RecurrenceRule {
    const { basis, interval, until } =
      rule ?? RepeatRules.#ruleFrom(date, { frequency });
    return RepeatText.spelledOut(
      RepeatRules.#ruleFrom(date, { frequency, basis, interval, until }),
    );
  }

  /**
   * A date with a repeat, or without one when `rule` is null. Without a date it starts today,
   * and a day the rule does not fall on gives way to the first one after it. A rule that ends
   * before it begins changes nothing.
   */
  static repeating(
    due: Due | null,
    rule: RecurrenceRule | null,
    today: PlainDate,
  ): Due | null {
    if (rule === null) {
      return due === null ? null : { ...due, recurrence: null, text: "" };
    }
    const start = due === null ? today : Dates.parse(due.date);
    const anchored = { ...rule, anchor: Dates.format(start) };
    const first = new Recurrence(anchored).next(start, true);
    if (first === null) {
      return due;
    }
    return {
      date: Dates.format(first),
      time: due?.time ?? null,
      recurrence: anchored,
      text: "",
    };
  }

  /** Whether a rule comes round at all from a day on, before it ends. */
  static everFalls(rule: RecurrenceRule, start: string): boolean {
    const from = Dates.parse(start);
    return new Recurrence({ ...rule, anchor: start }).next(from, true) !== null;
  }

  /** Whether a day can be the last of a repeat that starts on another. */
  static mayEndOn(until: string, start: string): boolean {
    return Dates.compare(Dates.parse(until), Dates.parse(start)) >= 0;
  }

  /** A plain rule from a day on. */
  static #ruleFrom(
    date: string,
    parts: Pick<RecurrenceRule, "frequency"> & Partial<RecurrenceRule>,
  ): RecurrenceRule {
    return {
      basis: "schedule",
      interval: 1,
      weekdays: [],
      monthDays: [],
      nthWeekday: null,
      month: null,
      anchor: date,
      until: null,
      ...parts,
    };
  }
}
