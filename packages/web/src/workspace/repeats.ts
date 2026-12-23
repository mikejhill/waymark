/** @file How a task repeats: the usual choices, a rule put together from parts, and how each reads (P1). */

import {
  compareDates,
  formatIsoDate,
  monthName,
  nextOccurrence,
  parseIsoDate,
  weekday,
  weekdayName,
  type Due,
  type PlainDate,
  type RecurrenceRule,
  type Weekday,
} from "@waymark/core";

import type { DateText } from "./date-text.js";

/** The weekdays, Monday first. */
export const WEEKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 0];

/** The weekdays of a working week. */
const WORKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5];

/** A weekday's name: "Friday", or "Fri". */
export function dayName(
  day: Weekday,
  length: "long" | "short" = "long",
): string {
  // January 1, 2023 was a Sunday.
  return weekdayName({ year: 2023, month: 1, day: day + 1 }, length);
}

/** A place in a row: "1st", "22nd". */
function nth(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const ending = teen ? undefined : ["th", "st", "nd", "rd"][n % 10];
  return `${String(n)}${ending ?? "th"}`;
}

/** Words in a row: "Mon, Wed, and Fri". */
function listed(words: readonly string[]): string {
  return words.length < 3
    ? words.join(" and ")
    : `${words.slice(0, -1).join(", ")}, and ${words.at(-1) ?? ""}`;
}

/** The days a rule falls on, taken from its first day where it names none. */
function impliedDays(rule: RecurrenceRule): Partial<RecurrenceRule> {
  const from = parseIsoDate(rule.anchor);
  switch (rule.frequency) {
    case "hour":
    case "day":
      return {};
    case "week":
      return { weekdays: [weekday(from)] };
    case "month":
      return rule.nthWeekday === null ? { monthDays: [from.day] } : {};
    case "year":
      return { month: from.month, monthDays: [from.day] };
  }
}

/** A rule with what its first day implies written out, so that it says the same whatever the date. */
export function spelledOut(rule: RecurrenceRule): RecurrenceRule {
  const { weekdays, monthDays, month } = rule;
  return {
    ...rule,
    ...impliedDays(rule),
    ...(weekdays.length > 0 ? { weekdays } : {}),
    ...(monthDays.length > 0 ? { monthDays } : {}),
    ...(month === null ? {} : { month }),
  };
}

/** The days a weekly rule falls on. */
function weeklyText(rule: RecurrenceRule): string {
  const days = WEEKDAYS.filter((day) => rule.weekdays.includes(day));
  return ` on ${listed(days.map((day) => dayName(day)))}`;
}

/** The days a monthly rule falls on. */
function monthlyText(rule: RecurrenceRule): string {
  if (rule.nthWeekday !== null) {
    const { n, weekday: day } = rule.nthWeekday;
    return ` on the ${n === -1 ? "last" : nth(n)} ${dayName(day)}`;
  }
  const days = rule.monthDays.map((day) =>
    day === -1 ? "last day" : nth(day),
  );
  return ` on the ${listed(days)}`;
}

/** The day a yearly rule falls on. */
function yearlyText(rule: RecurrenceRule): string {
  const month = monthName(
    { year: 2024, month: rule.month ?? 1, day: 1 },
    "short",
  );
  return ` on ${month} ${String(rule.monthDays[0] ?? 1)}`;
}

/** The days a rule falls on. */
function daysText(rule: RecurrenceRule): string {
  switch (rule.frequency) {
    case "hour":
    case "day":
      return "";
    case "week":
      return weeklyText(rule);
    case "month":
      return monthlyText(rule);
    case "year":
      return yearlyText(rule);
  }
}

/** Whether a rule is every day of the working week. */
function isWorkdays(rule: RecurrenceRule): boolean {
  return (
    rule.frequency === "week" &&
    rule.interval === 1 &&
    WEEKDAYS.filter((day) => rule.weekdays.includes(day)).join("") ===
      WORKDAYS.join("")
  );
}

/** How a rule reads: "every 2 weeks on Monday and Friday until Jun 1, 2027". */
export function repeatText(rule: RecurrenceRule, dates: DateText): string {
  const full = spelledOut(rule);
  const { interval, frequency, basis, until } = full;
  const every =
    interval === 1
      ? `every ${frequency}`
      : `every ${String(interval)} ${frequency}s`;
  const text = isWorkdays(full) ? "every weekday" : `${every}${daysText(full)}`;
  const from = basis === "completion" ? ", counted from when it is done" : "";
  const end = until === null ? "" : ` until ${dates.full(parseIsoDate(until))}`;
  return `${text}${end}${from}`;
}

/** A plain rule from a day on. */
function ruleFrom(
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

/** The repeats that are picked most, for a task on a day. */
export function usualRepeats(date: string): RecurrenceRule[] {
  return [
    ruleFrom(date, { frequency: "day" }),
    ruleFrom(date, { frequency: "week", weekdays: WORKDAYS }),
    ruleFrom(date, { frequency: "week" }),
    ruleFrom(date, { frequency: "month" }),
    ruleFrom(date, { frequency: "year" }),
  ].map(spelledOut);
}

/** Whether two rules repeat alike, whenever each began. */
export function sameRepeat(a: RecurrenceRule, b: RecurrenceRule): boolean {
  const key = (rule: RecurrenceRule): string => {
    const { basis, frequency, interval, weekdays, monthDays, ...rest } =
      spelledOut(rule);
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
export function monthlyChoices(
  date: PlainDate,
): Pick<RecurrenceRule, "monthDays" | "nthWeekday">[] {
  const day = weekday(date);
  const n = Math.ceil(date.day / 7);
  return [
    { monthDays: [date.day], nthWeekday: null },
    // A fifth one is not in every month, so the last is meant.
    { monthDays: [], nthWeekday: { n: n === 5 ? -1 : n, weekday: day } },
    { monthDays: [-1], nthWeekday: null },
  ];
}

/** A rule with another frequency, or a new one, falling on the days its date implies. */
export function withFrequency(
  rule: RecurrenceRule | null,
  frequency: RecurrenceRule["frequency"],
  date: string,
): RecurrenceRule {
  const { basis, interval, until } = rule ?? ruleFrom(date, { frequency });
  return spelledOut(ruleFrom(date, { frequency, basis, interval, until }));
}

/**
 * A date with a repeat, or without one when `rule` is null. Without a date it starts today,
 * and a day the rule does not fall on gives way to the first one after it. A rule that ends
 * before it begins changes nothing.
 */
export function repeating(
  due: Due | null,
  rule: RecurrenceRule | null,
  today: PlainDate,
): Due | null {
  if (rule === null) {
    return due === null ? null : { ...due, recurrence: null, text: "" };
  }
  const start = due === null ? today : parseIsoDate(due.date);
  const anchored = { ...rule, anchor: formatIsoDate(start) };
  const first = nextOccurrence(anchored, start, true);
  if (first === null) {
    return due;
  }
  return {
    date: formatIsoDate(first),
    time: due?.time ?? null,
    recurrence: anchored,
    text: "",
  };
}

/** Whether a rule comes round at all from a day on, before it ends. */
export function everFalls(rule: RecurrenceRule, start: string): boolean {
  const from = parseIsoDate(start);
  return nextOccurrence({ ...rule, anchor: start }, from, true) !== null;
}

/** Whether a day can be the last of a repeat that starts on another. */
export function mayEndOn(until: string, start: string): boolean {
  return compareDates(parseIsoDate(until), parseIsoDate(start)) >= 0;
}
