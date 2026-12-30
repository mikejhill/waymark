/** @file Tests for the focus of a day: what is in it, and when it ends. */

import type { PlainDate, Task } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  FocusMarks,
  WorkspaceStates,
  type WorkspaceState,
} from "../src/index.ts";
import { Sample, T0 } from "./fixtures.ts";

const TODAY: PlainDate = { year: 2026, month: 12, day: 17 };

/** Makes workspaces with something in focus. */
class Focused {
  static readonly one = Sample.task({ id: "one" });
  static readonly two = Sample.task({ id: "two" });

  /** A workspace with some tasks, and a value of the setting. */
  static having(
    value: string | null,
    tasks: readonly Task[] = [Focused.one, Focused.two],
  ): WorkspaceState {
    const state = tasks.reduce(
      (before, entity) =>
        WorkspaceStates.withChange(before, {
          kind: "task",
          id: entity.id,
          entity,
        }),
      Sample.seeded(),
    );
    return value === null
      ? state
      : Sample.applyAll(state, [
          Sample.put({
            kind: "setting",
            value: {
              id: "focus",
              value,
              createdAt: T0,
              updatedAt: T0,
              deletedAt: null,
            },
          }),
        ]);
  }

  /** The value of the setting once tasks are in focus. */
  static with(...tasks: readonly Task[]): string {
    return new FocusMarks(Focused.having(null), TODAY).valueWith(tasks, true);
  }
}

describe("the focus of a day", () => {
  it("holds nothing until something is chosen", () => {
    const marks = new FocusMarks(Focused.having(null), TODAY);
    expect(marks.isSettled()).toBe(false);
    expect(marks.has(Focused.one)).toBe(false);
    expect(marks.ids().size).toBe(0);
  });

  it("holds what was put in it, until it is taken out", () => {
    const state = Focused.having(Focused.with(Focused.one, Focused.two));
    const marks = new FocusMarks(state, TODAY);
    expect([...marks.ids()]).toStrictEqual(["one", "two"]);
    const less = new FocusMarks(
      Focused.having(marks.valueWith([Focused.one], false)),
      TODAY,
    );
    expect([...less.ids()]).toStrictEqual(["two"]);
    expect(less.has(Focused.one)).toBe(false);
  });

  it("ends with the day", () => {
    const state = Focused.having(Focused.with(Focused.one));
    const next = new FocusMarks(state, { ...TODAY, day: 18 });
    expect(next.has(Focused.one)).toBe(false);
    expect(next.isSettled()).toBe(false);
  });

  it("lets go of a repeating task that was completed", () => {
    const daily = {
      ...Focused.one,
      due: {
        date: "2026-12-17",
        time: null,
        text: "every day",
        recurrence: {
          basis: "schedule",
          frequency: "day",
          interval: 1,
          weekdays: [],
          monthDays: [],
          nthWeekday: null,
          month: null,
          anchor: "2026-12-17",
          until: null,
        },
      },
    } as const;
    const done = { ...daily, completionCount: 1 };
    const marks = new FocusMarks(
      Focused.having(Focused.with(daily, Focused.two), [done, Focused.two]),
      TODAY,
    );
    expect(marks.has(done)).toBe(false);
    expect([...marks.ids()]).toStrictEqual(["two"]);
  });

  it("lets go of a completed task, and has it back when it is reopened", () => {
    const value = Focused.with(Focused.one);
    const at = (
      completedAt: string | null,
      completionCount: number,
    ): boolean => {
      const task = { ...Focused.one, completedAt, completionCount };
      return new FocusMarks(Focused.having(value, [task]), TODAY).has(task);
    };
    expect(at(T0, 1)).toBe(false);
    expect(at(null, 1)).toBe(true);
  });

  it("is settled for the day once nothing is chosen on purpose", () => {
    const marks = new FocusMarks(Focused.having(Focused.with()), TODAY);
    expect(marks.isSettled()).toBe(true);
  });

  it.each(["", "[]", "{", '{"day":"soon","marks":[]}'])(
    "takes %j as nothing",
    (value) => {
      const marks = new FocusMarks(Focused.having(value), TODAY);
      expect(marks.isSettled()).toBe(false);
    },
  );

  it("lets the oldest go rather than grow past what the server takes", () => {
    const many = Array.from({ length: 400 }, (_, at) =>
      Sample.task({ id: `task-with-a-long-id-${String(at)}` }),
    );
    const value = new FocusMarks(Focused.having(null, many), TODAY).valueWith(
      many,
      true,
    );
    expect(value.length).toBeLessThanOrEqual(8000);
    expect(value).toContain("task-with-a-long-id-399/");
    expect(value).not.toContain("task-with-a-long-id-0/");
  });
});
