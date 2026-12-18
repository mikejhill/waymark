/** @file Tests for recurrence occurrences and advancing recurring tasks. */

import { describe, expect, it } from "vitest";

import {
  advance,
  formatIsoDate,
  isOccurrence,
  nextOccurrence,
  parseIsoDate,
  type RecurrenceRule,
} from "../../src/index.js";

/** A rule with defaults for every field. */
function rule(overrides: Partial<RecurrenceRule>): RecurrenceRule {
  return {
    basis: "schedule",
    frequency: "day",
    interval: 1,
    weekdays: [],
    monthDays: [],
    nthWeekday: null,
    month: null,
    anchor: "2026-12-17",
    until: null,
    ...overrides,
  };
}

/** Next occurrence after an ISO date, as ISO text. */
function next(r: RecurrenceRule, after: string): string | null {
  const date = nextOccurrence(r, parseIsoDate(after));
  return date === null ? null : formatIsoDate(date);
}

describe("next occurrence", () => {
  it.each([
    [rule({}), "2026-12-17", "2026-12-18"],
    [rule({ interval: 3 }), "2026-12-17", "2026-12-20"],
    [rule({ frequency: "week" }), "2026-12-17", "2026-12-24"],
    [rule({ frequency: "week", interval: 2 }), "2026-12-17", "2026-12-31"],
    [rule({ frequency: "week", weekdays: [1, 5] }), "2026-12-18", "2026-12-21"],
    [
      rule({ frequency: "week", interval: 2, weekdays: [1] }),
      "2026-12-17",
      "2026-12-28",
    ],
    [rule({ frequency: "month" }), "2026-12-17", "2027-01-17"],
    [rule({ frequency: "month", monthDays: [31] }), "2027-01-31", "2027-02-28"],
    [rule({ frequency: "month", monthDays: [-1] }), "2027-02-28", "2027-03-31"],
    [
      rule({ frequency: "month", monthDays: [1, 15] }),
      "2027-01-01",
      "2027-01-15",
    ],
    [
      rule({ frequency: "month", nthWeekday: { n: 2, weekday: 2 } }),
      "2026-12-17",
      "2027-01-12",
    ],
    [
      rule({ frequency: "month", nthWeekday: { n: -1, weekday: 5 } }),
      "2026-12-25",
      "2027-01-29",
    ],
    [
      rule({ frequency: "year", month: 1, monthDays: [27] }),
      "2026-12-17",
      "2027-01-27",
    ],
    [
      rule({ frequency: "year", month: 2, monthDays: [29] }),
      "2027-01-01",
      "2027-02-28",
    ],
  ])("rule %# after %s is %s", (r, after, expected) => {
    expect(next(r, after)).toBe(expected);
  });

  it("stops at the until date", () => {
    expect(next(rule({ until: "2026-12-18" }), "2026-12-18")).toBeNull();
  });

  it("never produces dates before the anchor", () => {
    expect(
      isOccurrence(rule({ anchor: "2027-01-01" }), parseIsoDate("2026-12-31")),
    ).toBe(false);
  });
});

describe("advancing on completion", () => {
  const today = parseIsoDate("2026-12-17");

  it("moves a schedule-based task to its next occurrence", () => {
    const result = advance(rule({}), today, null, today, formatIsoDate);
    expect(result?.date).toEqual(parseIsoDate("2026-12-18"));
  });

  it("skips occurrences that are already past for overdue tasks", () => {
    const result = advance(
      rule({}),
      parseIsoDate("2026-12-10"),
      540,
      today,
      formatIsoDate,
    );
    expect(result).toEqual({
      date: parseIsoDate("2026-12-18"),
      time: 540,
      anchor: "2026-12-17",
    });
  });

  it("restarts completion-based rules from today", () => {
    const result = advance(
      rule({ basis: "completion", interval: 3, anchor: "2026-12-01" }),
      parseIsoDate("2026-12-04"),
      null,
      today,
      formatIsoDate,
    );
    expect(result).toEqual({
      date: parseIsoDate("2026-12-20"),
      time: null,
      anchor: "2026-12-17",
    });
  });

  it("rolls hourly rules over midnight", () => {
    const result = advance(
      rule({ frequency: "hour", interval: 4 }),
      today,
      22 * 60,
      today,
      formatIsoDate,
    );
    expect(result).toEqual({
      date: parseIsoDate("2026-12-18"),
      time: 120,
      anchor: "2026-12-17",
    });
  });

  it("ends when the next occurrence is past the until date", () => {
    expect(
      advance(rule({ until: "2026-12-17" }), today, null, today, formatIsoDate),
    ).toBeNull();
    expect(
      advance(
        rule({ frequency: "hour", interval: 4, until: "2026-12-17" }),
        today,
        23 * 60,
        today,
        formatIsoDate,
      ),
    ).toBeNull();
  });
});
