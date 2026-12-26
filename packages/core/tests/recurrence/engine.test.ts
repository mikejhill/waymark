/** @file Tests for recurrence occurrences and advancing recurring tasks. */

import { describe, expect, it } from "vitest";

import {
  Recurrence,
  Dates,
  TimeZone,
  type Completion,
  type PlainDate,
  type RecurrenceRule,
} from "../../src/index.ts";

describe("next occurrence", () => {
  it.each([
    [Rules.rule({}), "2026-12-17", "2026-12-18"],
    [Rules.rule({ interval: 3 }), "2026-12-17", "2026-12-20"],
    [Rules.rule({ frequency: "week" }), "2026-12-17", "2026-12-24"],
    [
      Rules.rule({ frequency: "week", interval: 2 }),
      "2026-12-17",
      "2026-12-31",
    ],
    [
      Rules.rule({ frequency: "week", weekdays: [1, 5] }),
      "2026-12-18",
      "2026-12-21",
    ],
    [
      Rules.rule({ frequency: "week", interval: 2, weekdays: [1] }),
      "2026-12-17",
      "2026-12-28",
    ],
    [Rules.rule({ frequency: "month" }), "2026-12-17", "2027-01-17"],
    [
      Rules.rule({ frequency: "month", monthDays: [31] }),
      "2027-01-31",
      "2027-02-28",
    ],
    [
      Rules.rule({ frequency: "month", monthDays: [-1] }),
      "2027-02-28",
      "2027-03-31",
    ],
    [
      Rules.rule({ frequency: "month", monthDays: [1, 15] }),
      "2027-01-01",
      "2027-01-15",
    ],
    [
      Rules.rule({ frequency: "month", nthWeekday: { n: 2, weekday: 2 } }),
      "2026-12-17",
      "2027-01-12",
    ],
    [
      Rules.rule({ frequency: "month", nthWeekday: { n: -1, weekday: 5 } }),
      "2026-12-25",
      "2027-01-29",
    ],
    [
      Rules.rule({ frequency: "year", month: 1, monthDays: [27] }),
      "2026-12-17",
      "2027-01-27",
    ],
    [
      Rules.rule({ frequency: "year", month: 2, monthDays: [29] }),
      "2027-01-01",
      "2027-02-28",
    ],
  ])("rule %# after %s is %s", (r, after, expected) => {
    expect(Rules.next(r, after)).toBe(expected);
  });

  it("stops at the until date", () => {
    expect(
      Rules.next(Rules.rule({ until: "2026-12-18" }), "2026-12-18"),
    ).toBeNull();
  });

  it("never produces dates before the anchor", () => {
    expect(
      new Recurrence(Rules.rule({ anchor: "2027-01-01" })).isOccurrence(
        Dates.parse("2026-12-31"),
      ),
    ).toBe(false);
  });
});

const UTC = new TimeZone("UTC");

/** Makes rules and completions, and reads the dates that follow. */
class Rules {
  /** A rule with defaults for every field. */
  static rule(overrides: Partial<RecurrenceRule>): RecurrenceRule {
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
  static next(r: RecurrenceRule, after: string): string | null {
    const date = new Recurrence(r).next(Dates.parse(after));
    return date === null ? null : Dates.format(date);
  }

  /** A completion at a UTC date and time, `HH:MM`. */
  static doneAt(date: string, time = "12:00", zone = UTC): Completion {
    const day: PlainDate = Dates.parse(date);
    const [hours = 0, minutes = 0] = time.split(":").map(Number);
    return { today: day, at: zone.instant(day, hours * 60 + minutes), zone };
  }
}

describe("advancing on completion", () => {
  const today = Dates.parse("2026-12-17");
  const done = Rules.doneAt("2026-12-17");

  it("moves a schedule-based task to its next occurrence", () => {
    const result = new Recurrence(Rules.rule({})).advance(today, null, done);
    expect(result?.date).toStrictEqual(Dates.parse("2026-12-18"));
  });

  it("skips occurrences that are already past for overdue tasks", () => {
    const result = new Recurrence(Rules.rule({})).advance(
      Dates.parse("2026-12-10"),
      540,
      done,
    );
    expect(result).toStrictEqual({
      date: Dates.parse("2026-12-18"),
      time: 540,
      anchor: "2026-12-17",
    });
  });

  it("restarts completion-based rules from today", () => {
    const result = new Recurrence(
      Rules.rule({ basis: "completion", interval: 3, anchor: "2026-12-01" }),
    ).advance(Dates.parse("2026-12-04"), null, done);
    expect(result).toStrictEqual({
      date: Dates.parse("2026-12-20"),
      time: null,
      anchor: "2026-12-17",
    });
  });

  it("rolls hourly rules over midnight", () => {
    const result = new Recurrence(
      Rules.rule({ frequency: "hour", interval: 4 }),
    ).advance(today, 22 * 60, Rules.doneAt("2026-12-17", "21:30"));
    expect(result).toStrictEqual({
      date: Dates.parse("2026-12-18"),
      time: 120,
      anchor: "2026-12-17",
    });
  });

  it("ends when the next occurrence is past the until date", () => {
    expect(
      new Recurrence(Rules.rule({ until: "2026-12-17" })).advance(
        today,
        null,
        done,
      ),
    ).toBeNull();
    expect(
      new Recurrence(
        Rules.rule({ frequency: "hour", interval: 4, until: "2026-12-17" }),
      ).advance(today, 23 * 60, Rules.doneAt("2026-12-17", "22:00")),
    ).toBeNull();
  });

  it("moves an overdue hourly rule past the time it is completed", () => {
    const result = new Recurrence(
      Rules.rule({ frequency: "hour", interval: 2 }),
    ).advance(
      Dates.parse("2026-12-16"),
      8 * 60,
      Rules.doneAt("2026-12-17", "11:15"),
    );
    expect(result).toStrictEqual({
      date: today,
      time: 12 * 60,
      anchor: "2026-12-17",
    });
  });

  it("restarts a completion-based hourly rule from the time it is completed", () => {
    const result = new Recurrence(
      Rules.rule({ frequency: "hour", interval: 2, basis: "completion" }),
    ).advance(today, 8 * 60, Rules.doneAt("2026-12-17", "12:00"));
    expect(result).toStrictEqual({
      date: today,
      time: 14 * 60,
      anchor: "2026-12-17",
    });
  });

  it("gives each hour its own instant when the clocks go forward", () => {
    const zone = new TimeZone("America/New_York");
    const march = Dates.parse("2027-03-14");
    const hourly = Rules.rule({ frequency: "hour", anchor: "2027-03-14" });
    const first = new Recurrence(hourly).advance(
      march,
      90,
      Rules.doneAt("2027-03-14", "01:00", zone),
    );
    expect(first).toMatchObject({ date: march, time: 3 * 60 + 30 });
    const gap = zone.instant(march, first?.time ?? 0) - zone.instant(march, 90);
    expect(gap).toBe(3_600_000);
  });

  it("goes past a time that happens twice when the clocks go back", () => {
    const zone = new TimeZone("America/New_York");
    const november = Dates.parse("2027-11-07");
    const hourly = Rules.rule({ frequency: "hour", anchor: "2027-11-07" });
    const next = new Recurrence(hourly).advance(november, 90, {
      today: november,
      at: zone.instant(november, 90),
      zone,
    });
    expect(next).toMatchObject({ date: november, time: 2 * 60 + 30 });
  });
});

describe("hourly days and long intervals", () => {
  it("finds the day an hourly occurrence falls on when the interval is not a day", () => {
    const every25 = Rules.rule({
      frequency: "hour",
      interval: 25,
      anchor: "2027-01-01",
    });
    expect(Rules.next(every25, "2027-01-01")).toBe("2027-01-02");
  });

  it("finds an occurrence more than a century away", () => {
    expect(
      Rules.next(
        Rules.rule({ frequency: "year", interval: 101 }),
        "2026-12-17",
      ),
    ).toBe("2127-12-17");
  });

  it("gives up quickly on a rule that never occurs", () => {
    const rare = Rules.rule({
      frequency: "month",
      interval: 960,
      nthWeekday: { n: 5, weekday: 1 },
      anchor: "2027-02-01",
    });
    const started = performance.now();
    expect(new Recurrence(rare).next(Dates.parse("2027-02-01"))).toBeNull();
    expect(performance.now() - started).toBeLessThan(2000);
  });
});
