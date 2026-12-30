/** @file Tests for the daily plan: which tasks it holds, in what order, in which zone. */

import type { Task } from "@waymark/core";
import { describe, expect, it } from "vitest";

import { Planner, WorkspaceStates, type WorkspaceState } from "../src/index.ts";
import { Sample, T0, T1 } from "./fixtures.ts";

const NOON = new Date("2026-12-17T12:00:00.000Z");

/** Makes tasks for a day. */
class Days {
  /** A task due on a date. */
  static due(
    id: string,
    date: string,
    time: string | null = null,
    more: Partial<Task> = {},
  ): Task {
    return Sample.task({
      id,
      due: { date, time, recurrence: null, text: "" },
      ...more,
    });
  }

  /** A workspace holding tasks. */
  static having(...tasks: readonly Task[]): WorkspaceState {
    return tasks.reduce(
      (state, entity) =>
        WorkspaceStates.withChange(state, {
          kind: "task",
          id: entity.id,
          entity,
        }),
      Sample.seeded(),
    );
  }

  /** The ids in a list of tasks. */
  static ids(tasks: readonly Task[]): string[] {
    return tasks.map((entity) => entity.id);
  }
}

describe("the daily plan", () => {
  it("splits overdue from today and leaves the rest out", () => {
    const plan = new Planner(
      Days.having(
        Days.due("recent", "2026-12-16"),
        Days.due("old", "2026-12-01"),
        Days.due("now", "2026-12-17"),
        Days.due("later", "2026-12-18"),
        Sample.task({ id: "undated" }),
      ),
    ).plan(NOON);
    expect(Days.ids(plan.overdue)).toStrictEqual(["old", "recent"]);
    expect(Days.ids(plan.today)).toStrictEqual(["now"]);
  });

  it("sorts by priority, then by time and place", () => {
    const day = "2026-12-17";
    const plan = new Planner(
      Days.having(
        Days.due("second", day, null, { priority: 4, order: "b" }),
        Days.due("first", day, null, { priority: 4, order: "a" }),
        Days.due("urgent", day, null, { priority: 1, order: "c" }),
        Days.due("evening", day, "18:00"),
        Days.due("morning", day, "09:00"),
      ),
    ).plan(NOON);
    expect(Days.ids(plan.today)).toStrictEqual([
      "urgent",
      "morning",
      "evening",
      "first",
      "second",
    ]);
  });

  it("holds deadlines too, and is late from whichever day comes first", () => {
    const plan = new Planner(
      Days.having(
        Sample.task({ id: "missed", deadline: "2026-12-16" }),
        Sample.task({ id: "due", deadline: "2026-12-17" }),
        Sample.task({ id: "ahead", deadline: "2026-12-18" }),
        Days.due("early", "2026-12-20", null, { deadline: "2026-12-17" }),
        Days.due("both", "2026-12-17", null, { deadline: "2026-12-15" }),
      ),
    ).plan(NOON);
    expect(Days.ids(plan.overdue)).toStrictEqual(["both", "missed"]);
    expect(Days.ids(plan.today)).toStrictEqual(["early", "due"]);
  });

  it("leaves out completed and deleted tasks", () => {
    const plan = new Planner(
      Days.having(
        Days.due("done", "2026-12-17", null, { completedAt: T1 }),
        Days.due("gone", "2026-12-17", null, { deletedAt: T1 }),
      ),
    ).plan(NOON);
    expect(Days.ids(plan.today)).toStrictEqual([]);
  });

  it("uses the day in the account's time zone", () => {
    const entity = {
      id: "timeZone" as const,
      value: "Asia/Tokyo",
      createdAt: T0,
      updatedAt: T0,
      deletedAt: null,
    };
    const state = WorkspaceStates.withChange(
      Days.having(Days.due("t", "2026-12-18")),
      {
        kind: "setting",
        id: "timeZone",
        entity,
      },
    );
    const evening = new Date("2026-12-17T20:00:00.000Z");
    expect(Days.ids(new Planner(state).plan(evening).today)).toStrictEqual([
      "t",
    ]);
  });
});
