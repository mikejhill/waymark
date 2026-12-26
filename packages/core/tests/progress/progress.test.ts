/** @file Tests for goals and streaks. */

import { describe, expect, it } from "vitest";

import {
  plainDate,
  progressFor,
  type DayTally,
  type Progress,
  type ProgressPlan,
} from "../../src/index.ts";

/** A Friday. */
const TODAY = plainDate(2026, 12, 18);
const PLAN: ProgressPlan = {
  goals: [{ from: "2026-12-01", daily: 2, weekly: 5 }],
  daysOff: [6, 0],
  breaks: [],
};

/** Finished tasks by day in December. */
function tallies(counts: Readonly<Record<number, number>>): DayTally[] {
  return Object.entries(counts).map(([day, count]) => ({
    day: `2026-12-${day.padStart(2, "0")}`,
    projectId: "home",
    count,
  }));
}

/** Progress today, with some of the plan changed. */
function progress(
  counts: Readonly<Record<number, number>>,
  changes: Partial<ProgressPlan> = {},
): Progress {
  return progressFor({ ...PLAN, ...changes }, tallies(counts), TODAY);
}

describe("today and this week", () => {
  it("add up every project", () => {
    const { days, weeks } = progressFor(
      PLAN,
      [
        { day: "2026-12-18", projectId: "home", count: 1 },
        { day: "2026-12-18", projectId: null, count: 2 },
        { day: "2026-12-14", projectId: "work", count: 1 },
      ],
      TODAY,
    );
    expect(days.at(-1)).toStrictEqual({
      from: "2026-12-18",
      count: 3,
      goal: 2,
      rest: false,
    });
    expect(weeks).toStrictEqual([
      { from: "2026-12-14", count: 4, goal: 5, rest: false },
    ]);
  });

  it("are there when nothing was ever finished", () => {
    const { days, weeks, dayStreak } = progress({});
    expect(days).toHaveLength(5);
    expect(weeks).toHaveLength(1);
    expect(dayStreak).toStrictEqual({ current: 0, best: 0 });
  });
});

describe("day streaks", () => {
  it.each<[string, Record<number, number>, number, number]>([
    ["count days in a row", { 16: 2, 17: 3, 18: 2 }, 3, 3],
    ["wait for today", { 16: 2, 17: 2, 18: 1 }, 2, 2],
    ["break on a missed day", { 14: 2, 15: 2, 16: 1, 17: 2 }, 1, 2],
    ["pass over days off", { 11: 2, 14: 2, 15: 2, 16: 2, 17: 2 }, 5, 5],
    ["count a day off that was used", { 11: 2, 12: 2, 14: 2 }, 0, 3],
  ])("%s", (_name, counts, current, best) => {
    expect(progress(counts).dayStreak).toStrictEqual({ current, best });
  });

  it("pass over a break, also one that has not ended", () => {
    const counts = { 14: 2, 17: 2 };
    expect(
      progress(counts, { breaks: [{ from: "2026-12-15", to: "2026-12-16" }] })
        .dayStreak.current,
    ).toBe(2);
    expect(
      progress({ 14: 2 }, { breaks: [{ from: "2026-12-15", to: null }] })
        .dayStreak.current,
    ).toBe(1);
  });

  it("hold each day to the goal of its time", () => {
    const goals = [
      { from: "2026-12-01", daily: 1, weekly: 0 },
      { from: "2026-12-17", daily: 3, weekly: 0 },
    ];
    expect(progress({ 15: 1, 16: 1, 17: 3 }, { goals }).dayStreak.current).toBe(
      3,
    );
    expect(progress({ 15: 1, 16: 1, 17: 2 }, { goals }).dayStreak.current).toBe(
      0,
    );
  });

  it("need a goal", () => {
    const goals = [{ from: "2026-12-01", daily: 0, weekly: 0 }];
    expect(progress({ 16: 9, 17: 9 }, { goals }).dayStreak.current).toBe(0);
  });
});

describe("week streaks", () => {
  it("count weeks in a row and wait for this one", () => {
    expect(progress({ 2: 5, 9: 5, 14: 1 }).weekStreak).toStrictEqual({
      current: 2,
      best: 2,
    });
  });

  it("pass over a week with a break in it", () => {
    const breaks = [{ from: "2026-12-09", to: "2026-12-10" }];
    expect(progress({ 2: 5, 8: 1, 14: 5 }, { breaks }).weekStreak.current).toBe(
      2,
    );
  });
});
