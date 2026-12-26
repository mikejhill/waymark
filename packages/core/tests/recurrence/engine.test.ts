/** @file Tests for recurrence occurrences and advancing recurring tasks. */

import { describe, expect, it } from "vitest";

import {
  advance,
  formatIsoDate,
  isOccurrence,
  nextOccurrence,
  parseIsoDate,
  TimeZone,
  type Completion,
  type PlainDate,
  type RecurrenceRule,
} from "../../src/index.ts";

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

const UTC = new TimeZone("UTC");

/** A completion at a UTC date and time, `HH:MM`. */
function doneAt(date: string, time = "12:00", zone = UTC): Completion {
  const day: PlainDate = parseIsoDate(date);
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  return { today: day, at: zone.instant(day, hours * 60 + minutes), zone };
}

describe("advancing on completion", () => {
  const today = parseIsoDate("2026-12-17");
  const done = doneAt("2026-12-17");

  it("moves a schedule-based task to its next occurrence", () => {
    const result = advance(rule({}), today, null, done, formatIsoDate);
    expect(result?.date).toStrictEqual(parseIsoDate("2026-12-18"));
  });

  it("skips occurrences that are already past for overdue tasks", () => {
    const result = advance(
      rule({}),
      parseIsoDate("2026-12-10"),
      540,
      done,
      formatIsoDate,
    );
    expect(result).toStrictEqual({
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
      done,
      formatIsoDate,
    );
    expect(result).toStrictEqual({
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
      doneAt("2026-12-17", "21:30"),
      formatIsoDate,
    );
    expect(result).toStrictEqual({
      date: parseIsoDate("2026-12-18"),
      time: 120,
      anchor: "2026-12-17",
    });
  });

  it("ends when the next occurrence is past the until date", () => {
    expect(
      advance(rule({ until: "2026-12-17" }), today, null, done, formatIsoDate),
    ).toBeNull();
    expect(
      advance(
        rule({ frequency: "hour", interval: 4, until: "2026-12-17" }),
        today,
        23 * 60,
        doneAt("2026-12-17", "22:00"),
        formatIsoDate,
      ),
    ).toBeNull();
  });

  it("moves an overdue hourly rule past the time it is completed", () => {
    const result = advance(
      rule({ frequency: "hour", interval: 2 }),
      parseIsoDate("2026-12-16"),
      8 * 60,
      doneAt("2026-12-17", "11:15"),
      formatIsoDate,
    );
    expect(result).toStrictEqual({
      date: today,
      time: 12 * 60,
      anchor: "2026-12-17",
    });
  });

  it("restarts a completion-based hourly rule from the time it is completed", () => {
    const result = advance(
      rule({ frequency: "hour", interval: 2, basis: "completion" }),
      today,
      8 * 60,
      doneAt("2026-12-17", "12:00"),
      formatIsoDate,
    );
    expect(result).toStrictEqual({
      date: today,
      time: 14 * 60,
      anchor: "2026-12-17",
    });
  });

  it("gives each hour its own instant when the clocks go forward", () => {
    const zone = new TimeZone("America/New_York");
    const march = parseIsoDate("2027-03-14");
    const hourly = rule({ frequency: "hour", anchor: "2027-03-14" });
    const first = advance(
      hourly,
      march,
      90,
      doneAt("2027-03-14", "01:00", zone),
      formatIsoDate,
    );
    expect(first).toMatchObject({ date: march, time: 3 * 60 + 30 });
    const gap = zone.instant(march, first?.time ?? 0) - zone.instant(march, 90);
    expect(gap).toBe(3_600_000);
  });

  it("goes past a time that happens twice when the clocks go back", () => {
    const zone = new TimeZone("America/New_York");
    const november = parseIsoDate("2027-11-07");
    const hourly = rule({ frequency: "hour", anchor: "2027-11-07" });
    const next = advance(
      hourly,
      november,
      90,
      { today: november, at: zone.instant(november, 90), zone },
      formatIsoDate,
    );
    expect(next).toMatchObject({ date: november, time: 2 * 60 + 30 });
  });
});

describe("hourly days and long intervals", () => {
  it("finds the day an hourly occurrence falls on when the interval is not a day", () => {
    const every25 = rule({
      frequency: "hour",
      interval: 25,
      anchor: "2027-01-01",
    });
    expect(next(every25, "2027-01-01")).toBe("2027-01-02");
  });

  it("finds an occurrence more than a century away", () => {
    expect(next(rule({ frequency: "year", interval: 101 }), "2026-12-17")).toBe(
      "2127-12-17",
    );
  });

  it("gives up quickly on a rule that never occurs", () => {
    const rare = rule({
      frequency: "month",
      interval: 960,
      nthWeekday: { n: 5, weekday: 1 },
      anchor: "2027-02-01",
    });
    const started = performance.now();
    expect(nextOccurrence(rare, parseIsoDate("2027-02-01"))).toBeNull();
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
