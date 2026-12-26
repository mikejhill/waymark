/** @file Tests for the daily plan: which tasks it holds, in what order, in which zone. */

import type { Task } from "@waymark/core";
import { describe, expect, it } from "vitest";

import { planFor, withChange, type WorkspaceState } from "../src/index.ts";
import { seeded, T0, T1, task } from "./fixtures.ts";

const NOON = new Date("2026-12-17T12:00:00.000Z");

/** A task due on a date. */
function due(
  id: string,
  date: string,
  time: string | null = null,
  more: Partial<Task> = {},
): Task {
  return task({ id, due: { date, time, recurrence: null, text: "" }, ...more });
}

/** A workspace holding tasks. */
function having(...tasks: readonly Task[]): WorkspaceState {
  return tasks.reduce(
    (state, entity) =>
      withChange(state, { kind: "task", id: entity.id, entity }),
    seeded(),
  );
}

/** The ids in a list of tasks. */
function ids(tasks: readonly Task[]): string[] {
  return tasks.map((entity) => entity.id);
}

describe("the daily plan", () => {
  it("splits overdue from today and leaves the rest out", () => {
    const plan = planFor(
      having(
        due("recent", "2026-12-16"),
        due("old", "2026-12-01"),
        due("now", "2026-12-17"),
        due("later", "2026-12-18"),
        task({ id: "undated" }),
      ),
      NOON,
    );
    expect(ids(plan.overdue)).toStrictEqual(["old", "recent"]);
    expect(ids(plan.today)).toStrictEqual(["now"]);
  });

  it("puts timed tasks first, then sorts by priority and place", () => {
    const day = "2026-12-17";
    const plan = planFor(
      having(
        due("second", day, null, { priority: 4, order: "b" }),
        due("first", day, null, { priority: 4, order: "a" }),
        due("urgent", day, null, { priority: 1, order: "c" }),
        due("evening", day, "18:00"),
        due("morning", day, "09:00"),
      ),
      NOON,
    );
    expect(ids(plan.today)).toStrictEqual([
      "morning",
      "evening",
      "urgent",
      "first",
      "second",
    ]);
  });

  it("leaves out completed and deleted tasks", () => {
    const plan = planFor(
      having(
        due("done", "2026-12-17", null, { completedAt: T1 }),
        due("gone", "2026-12-17", null, { deletedAt: T1 }),
      ),
      NOON,
    );
    expect(ids(plan.today)).toStrictEqual([]);
  });

  it("uses the day in the account's time zone", () => {
    const entity = {
      id: "timeZone" as const,
      value: "Asia/Tokyo",
      createdAt: T0,
      updatedAt: T0,
      deletedAt: null,
    };
    const state = withChange(having(due("t", "2026-12-18")), {
      kind: "setting",
      id: "timeZone",
      entity,
    });
    const evening = new Date("2026-12-17T20:00:00.000Z");
    expect(ids(planFor(state, evening).today)).toStrictEqual(["t"]);
  });
});
