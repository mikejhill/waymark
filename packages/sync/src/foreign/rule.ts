/** @file iCalendar repeat rules, as far as Waymark can say the same thing. */

import {
  Dates,
  type PlainDate,
  type RecurrenceRule,
  type Weekday,
} from "@waymark/core";

/** A rule's parts by name. */
type Parts = ReadonlyMap<string, string>;

/** What a rule narrows its repeats to. */
type Narrowing = Pick<
  RecurrenceRule,
  "weekdays" | "monthDays" | "nthWeekday" | "month"
>;

/** Reads the repeat rules that calendars share. */
export class RuleReader {
  static readonly #days = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  static readonly #frequencies: ReadonlyMap<
    string,
    RecurrenceRule["frequency"]
  > = new Map([
    ["HOURLY", "hour"],
    ["DAILY", "day"],
    ["WEEKLY", "week"],
    ["MONTHLY", "month"],
    ["YEARLY", "year"],
  ]);
  /** Parts of a rule that are understood. */
  static readonly #knownParts = new Set([
    "FREQ",
    "INTERVAL",
    "BYDAY",
    "BYMONTHDAY",
    "BYMONTH",
    "UNTIL",
    "WKST",
  ]);
  /** Repeats on the weekday, day, or date it starts on. */
  static readonly #asItStarts: Narrowing = {
    weekdays: [],
    monthDays: [],
    nthWeekday: null,
    month: null,
  };

  /**
   * A rule such as `FREQ=WEEKLY;BYDAY=MO`, starting on a day.
   * @param rule - The text of the rule.
   * @param date - The day it starts on.
   * @param readDay - Reads the day a rule ends.
   * @returns Null when Waymark cannot say the same thing, such as a number of repeats.
   */
  static read(
    rule: string,
    date: PlainDate,
    readDay: (text: string) => string | null,
  ): RecurrenceRule | null {
    const parts = RuleReader.#partsOf(rule);
    const often = RuleReader.#frequencyOf(parts);
    const until = RuleReader.#endOf(parts, readDay);
    if (
      often === null ||
      until === false ||
      [...parts.keys()].some((part) => !RuleReader.#knownParts.has(part))
    ) {
      return null;
    }
    const narrow = RuleReader.#narrowing(often.frequency, parts, date);
    // Waymark can skip weeks or months, or pick days in them, but not both, nor skip years.
    const skips = often.interval > 1;
    if (
      narrow === null ||
      (skips &&
        (narrow !== RuleReader.#asItStarts || often.frequency === "year"))
    ) {
      return null;
    }
    return {
      basis: "schedule",
      ...often,
      ...narrow,
      anchor: Dates.format(date),
      until,
    };
  }

  /** The parts of a rule by name. */
  static #partsOf(rule: string): Parts {
    return new Map(
      rule
        .toUpperCase()
        .replace(/^RRULE:/, "")
        .split(";")
        .filter((part) => part !== "")
        .map((part) => {
          const [name = "", value = ""] = part.split("=");
          return [name, value];
        }),
    );
  }

  /** The weekdays in a list such as `MO,WE` or `2TU`, each with its number in the month or 0. */
  static #weekdaysIn(
    list: string | undefined,
  ): { readonly n: number; readonly weekday: Weekday }[] {
    return (list ?? "").split(",").flatMap((item) => {
      const index = RuleReader.#days.indexOf(item.slice(-2));
      const n = Number(item.slice(0, -2));
      return index === -1 || !Number.isInteger(n)
        ? []
        : // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the place of a weekday among seven
          [{ n, weekday: index as Weekday }];
    });
  }

  /** The weekdays of a weekly rule. */
  static #weekly(parts: Parts, date: PlainDate): Narrowing {
    const days = RuleReader.#weekdaysIn(parts.get("BYDAY")).map(
      (day) => day.weekday,
    );
    return days.every((day) => day === Dates.weekday(date))
      ? RuleReader.#asItStarts
      : { ...RuleReader.#asItStarts, weekdays: days };
  }

  /** The weekday of a monthly rule, such as the second Tuesday. */
  static #monthlyWeekday(parts: Parts): Narrowing | null {
    const [nth, ...more] = RuleReader.#weekdaysIn(parts.get("BYDAY"));
    return nth !== undefined &&
      more.length === 0 &&
      (nth.n === -1 || (nth.n >= 1 && nth.n <= 5))
      ? { ...RuleReader.#asItStarts, nthWeekday: nth }
      : null;
  }

  /** The days of a monthly rule. */
  static #monthly(parts: Parts, date: PlainDate): Narrowing | null {
    if (parts.has("BYDAY")) {
      return parts.has("BYMONTHDAY") ? null : RuleReader.#monthlyWeekday(parts);
    }
    const days = (parts.get("BYMONTHDAY") ?? String(date.day))
      .split(",")
      .map(Number);
    if (days.every((day) => day === date.day)) {
      return RuleReader.#asItStarts;
    }
    return days.every((day) => day === -1 || (day >= 1 && day <= 31))
      ? { ...RuleReader.#asItStarts, monthDays: days }
      : null;
  }

  /** The day of a yearly rule, which has to be the day it starts. */
  static #yearly(parts: Parts, { month, day }: PlainDate): Narrowing | null {
    const is = (name: string, value: number): boolean =>
      Number(parts.get(name) ?? value) === value;
    return !parts.has("BYDAY") && is("BYMONTH", month) && is("BYMONTHDAY", day)
      ? RuleReader.#asItStarts
      : null;
  }

  /** What a rule narrows its repeats to; null when Waymark cannot say it. */
  static #narrowing(
    frequency: RecurrenceRule["frequency"],
    parts: Parts,
    date: PlainDate,
  ): Narrowing | null {
    if (frequency === "year") {
      return RuleReader.#yearly(parts, date);
    }
    if (parts.has("BYMONTH")) {
      return null;
    }
    switch (frequency) {
      case "week":
        return parts.has("BYMONTHDAY") ? null : RuleReader.#weekly(parts, date);
      case "month":
        return RuleReader.#monthly(parts, date);
      case "hour":
      case "day":
        return parts.has("BYDAY") || parts.has("BYMONTHDAY")
          ? null
          : RuleReader.#asItStarts;
    }
  }

  /** How often a rule repeats; null when Waymark cannot say it. */
  static #frequencyOf(
    parts: Parts,
  ): Pick<RecurrenceRule, "frequency" | "interval"> | null {
    const frequency = RuleReader.#frequencies.get(parts.get("FREQ") ?? "");
    const interval = Number(parts.get("INTERVAL") ?? 1);
    return frequency !== undefined &&
      Number.isInteger(interval) &&
      interval >= 1 &&
      interval <= 999
      ? { frequency, interval }
      : null;
  }

  /** When a rule ends: `false` when the end cannot be read. */
  static #endOf(
    parts: Parts,
    readDay: (text: string) => string | null,
  ): string | null | false {
    const until = parts.get("UNTIL");
    return until === undefined ? null : (readDay(until) ?? false);
  }
}
