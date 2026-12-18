/** @file iCalendar repeat rules, as far as Waymark can say the same thing. */

import {
  formatIsoDate,
  weekday,
  type PlainDate,
  type RecurrenceRule,
  type Weekday,
} from "@waymark/core";

const DAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

const FREQUENCIES: ReadonlyMap<string, RecurrenceRule["frequency"]> = new Map([
  ["HOURLY", "hour"],
  ["DAILY", "day"],
  ["WEEKLY", "week"],
  ["MONTHLY", "month"],
  ["YEARLY", "year"],
]);

/** Parts of a rule that are understood. */
const KNOWN_PARTS = new Set([
  "FREQ",
  "INTERVAL",
  "BYDAY",
  "BYMONTHDAY",
  "BYMONTH",
  "UNTIL",
  "WKST",
]);

/** A rule's parts by name. */
type Parts = ReadonlyMap<string, string>;

/** What a rule narrows its repeats to. */
type Narrowing = Pick<
  RecurrenceRule,
  "weekdays" | "monthDays" | "nthWeekday" | "month"
>;

/** Repeats on the weekday, day, or date it starts on. */
const AS_IT_STARTS: Narrowing = {
  weekdays: [],
  monthDays: [],
  nthWeekday: null,
  month: null,
};

/** The parts of a rule by name. */
function partsOf(rule: string): Parts {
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
function weekdaysIn(
  list: string | undefined,
): { readonly n: number; readonly weekday: Weekday }[] {
  return (list ?? "").split(",").flatMap((item) => {
    const index = DAYS.indexOf(item.slice(-2));
    const n = Number(item.slice(0, -2));
    return index === -1 || !Number.isInteger(n)
      ? []
      : [{ n, weekday: index as Weekday }];
  });
}

/** The weekdays of a weekly rule. */
function weekly(parts: Parts, date: PlainDate): Narrowing {
  const days = weekdaysIn(parts.get("BYDAY")).map((day) => day.weekday);
  return days.every((day) => day === weekday(date))
    ? AS_IT_STARTS
    : { ...AS_IT_STARTS, weekdays: days };
}

/** The weekday of a monthly rule, such as the second Tuesday. */
function monthlyWeekday(parts: Parts): Narrowing | null {
  const [nth, ...more] = weekdaysIn(parts.get("BYDAY"));
  return nth !== undefined &&
    more.length === 0 &&
    (nth.n === -1 || (nth.n >= 1 && nth.n <= 5))
    ? { ...AS_IT_STARTS, nthWeekday: nth }
    : null;
}

/** The days of a monthly rule. */
function monthly(parts: Parts, date: PlainDate): Narrowing | null {
  if (parts.has("BYDAY")) {
    return parts.has("BYMONTHDAY") ? null : monthlyWeekday(parts);
  }
  const days = (parts.get("BYMONTHDAY") ?? String(date.day))
    .split(",")
    .map(Number);
  if (days.every((day) => day === date.day)) {
    return AS_IT_STARTS;
  }
  return days.every((day) => day === -1 || (day >= 1 && day <= 31))
    ? { ...AS_IT_STARTS, monthDays: days }
    : null;
}

/** The day of a yearly rule, which has to be the day it starts. */
function yearly(parts: Parts, { month, day }: PlainDate): Narrowing | null {
  const is = (name: string, value: number): boolean =>
    Number(parts.get(name) ?? value) === value;
  return !parts.has("BYDAY") && is("BYMONTH", month) && is("BYMONTHDAY", day)
    ? AS_IT_STARTS
    : null;
}

/** What a rule narrows its repeats to; null when Waymark cannot say it. */
function narrowing(
  frequency: RecurrenceRule["frequency"],
  parts: Parts,
  date: PlainDate,
): Narrowing | null {
  if (frequency === "year") {
    return yearly(parts, date);
  }
  if (parts.has("BYMONTH")) {
    return null;
  }
  switch (frequency) {
    case "week":
      return parts.has("BYMONTHDAY") ? null : weekly(parts, date);
    case "month":
      return monthly(parts, date);
    case "hour":
    case "day":
      return parts.has("BYDAY") || parts.has("BYMONTHDAY")
        ? null
        : AS_IT_STARTS;
  }
}

/** How often a rule repeats; null when Waymark cannot say it. */
function frequencyOf(
  parts: Parts,
): Pick<RecurrenceRule, "frequency" | "interval"> | null {
  const frequency = FREQUENCIES.get(parts.get("FREQ") ?? "");
  const interval = Number(parts.get("INTERVAL") ?? 1);
  return frequency !== undefined &&
    Number.isInteger(interval) &&
    interval >= 1 &&
    interval <= 999
    ? { frequency, interval }
    : null;
}

/** When a rule ends: `false` when the end cannot be read. */
function endOf(
  parts: Parts,
  readDay: (text: string) => string | null,
): string | null | false {
  const until = parts.get("UNTIL");
  return until === undefined ? null : (readDay(until) ?? false);
}

/**
 * A rule such as `FREQ=WEEKLY;BYDAY=MO`, starting on a day.
 * @param readDay - Reads the day a rule ends.
 * @returns Null when Waymark cannot say the same thing, such as a number of repeats.
 */
export function readRule(
  rule: string,
  date: PlainDate,
  readDay: (text: string) => string | null,
): RecurrenceRule | null {
  const parts = partsOf(rule);
  const often = frequencyOf(parts);
  const until = endOf(parts, readDay);
  if (
    often === null ||
    until === false ||
    [...parts.keys()].some((part) => !KNOWN_PARTS.has(part))
  ) {
    return null;
  }
  const narrow = narrowing(often.frequency, parts, date);
  // Waymark can skip weeks or months, or pick days in them, but not both, nor skip years.
  const skips = often.interval > 1;
  if (
    narrow === null ||
    (skips && (narrow !== AS_IT_STARTS || often.frequency === "year"))
  ) {
    return null;
  }
  return {
    basis: "schedule",
    ...often,
    ...narrow,
    anchor: formatIsoDate(date),
    until,
  };
}
