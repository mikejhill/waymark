/** @file Tests for passing over a date of a repeating task. */

import { TaskLineParser, type Due, type Task } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  AccountSettings,
  Occurrences,
  type Command,
  ReadingContexts,
  TaskActions,
  WorkspaceStates,
} from "../src/index.ts";
import { Sample } from "./fixtures.ts";

const NOON = new Date("2026-12-17T12:00:00.000Z");
const STATE = Sample.seeded();

/** Makes repeating tasks. */
class Repeating {
  /** A task that repeats as written, now at a date. */
  static task(text: string, date: string): Task {
    const { due } = TaskLineParser.parse(
      `Water ${text}`,
      new ReadingContexts(STATE).forLine(NOON),
    );
    if (due === null) {
      throw new Error(`${text} is no date`);
    }
    return Sample.task({ due: { ...due, date } });
  }

  /** Where a task goes when its date is skipped. */
  static next(task: Task): Due | null {
    return task.due === null
      ? null
      : Occurrences.skipping(task.due, {
          today: { year: 2026, month: 12, day: 17 },
          at: NOON.getTime(),
          zone: new AccountSettings(STATE).timeZone(),
        });
  }
}

describe("skipping a date", () => {
  it.each([
    ["every day", "2026-12-17", "2026-12-18"],
    ["every day", "2026-12-20", "2026-12-21"],
    ["every week", "2026-12-17", "2026-12-24"],
  ])("moves %s from %s to %s", (text, from, to) => {
    expect(Repeating.next(Repeating.task(text, from))?.date).toBe(to);
  });

  it("keeps today's date when an earlier one was missed", () => {
    const next = Repeating.next(Repeating.task("every day", "2026-12-10"));
    expect(next?.date).toBe("2026-12-17");
  });

  it("counts from today when it repeats from when it is done", () => {
    const next = Repeating.next(Repeating.task("every! 3 days", "2026-12-10"));
    expect(next?.date).toBe("2026-12-20");
  });

  it("never goes back when it lies ahead, however often it is skipped", () => {
    const task = Repeating.task("every! 3 days", "2026-12-25");
    const once = Repeating.next(task);
    expect(once?.date).toBe("2026-12-28");
    expect(Repeating.next({ ...task, due: once })?.date).toBe("2026-12-31");
    const hourly = Repeating.next(
      Repeating.task("every! 2 hours at 5pm", "2026-12-17"),
    );
    expect(hourly).toMatchObject({ date: "2026-12-17", time: "19:00" });
  });

  it("has nowhere to go after the last year there is", () => {
    expect(
      Repeating.next(Repeating.task("every day", "9999-12-31")),
    ).toBeNull();
  });

  it("goes on to the next hour from now", () => {
    const next = Repeating.next(
      Repeating.task("every hour at 9am", "2026-12-16"),
    );
    expect(next).toMatchObject({ date: "2026-12-17", time: "13:00" });
  });

  it("keeps the time", () => {
    const next = Repeating.next(Repeating.task("every day 9am", "2026-12-17"));
    expect(next).toMatchObject({ date: "2026-12-18", time: "09:00" });
  });

  it("has nowhere to go without a repeat, or past its end", () => {
    const ending = Repeating.task("every day", "2026-12-17");
    const rule = ending.due?.recurrence ?? null;
    expect(rule).not.toBeNull();
    expect(Repeating.next(Sample.task())).toBeNull();
    expect(
      Repeating.next({
        ...ending,
        due:
          ending.due === null || rule === null
            ? null
            : { ...ending.due, recurrence: { ...rule, until: "2026-12-17" } },
      }),
    ).toBeNull();
  });
});

describe("skipping on two devices", () => {
  const task = Repeating.task("every day", "2026-12-15");
  const start = WorkspaceStates.withChange(STATE, {
    kind: "task",
    id: task.id,
    entity: task,
  });
  const actions = new TaskActions({
    state: start,
    now: NOON,
    newId: () => "c",
  });
  const commands = {
    skip: actions.skip(task),
    complete: actions.toggleComplete(task),
  };
  const after = (
    ...names: readonly (keyof typeof commands)[]
  ): Task | undefined =>
    Sample.applyAll(
      start,
      names.flatMap((name) => commands[name]),
    ).task.get(task.id);

  it("leaves a completion made elsewhere as it is", () => {
    expect(after("complete", "skip")).toMatchObject({
      due: { date: "2026-12-18" },
      completionCount: 1,
    });
  });

  it("is not completed as well by what saw the date before", () => {
    expect(after("skip", "complete")).toMatchObject({
      due: { date: "2026-12-17" },
      completionCount: 0,
    });
    expect(after("skip", "skip")?.due?.date).toBe("2026-12-17");
  });

  it("does not move a task that was deleted elsewhere", () => {
    const deleted: Command = {
      id: "d",
      type: "delete",
      at: NOON.toISOString(),
      kind: "task",
      entityId: task.id,
    };
    expect(
      Sample.applyAll(start, [deleted, ...commands.skip]).task.get(task.id)?.due
        ?.date,
    ).toBe("2026-12-15");
  });

  it("does not move a completed or deleted task", () => {
    const done = { ...task, completedAt: NOON.toISOString() };
    expect(actions.skip(done)).toStrictEqual([]);
    expect(
      actions.skip({ ...task, deletedAt: NOON.toISOString() }),
    ).toStrictEqual([]);
    const state = WorkspaceStates.withChange(start, {
      kind: "task",
      id: task.id,
      entity: done,
    });
    expect(
      Sample.applyAll(state, commands.skip).task.get(task.id)?.due?.date,
    ).toBe("2026-12-15");
  });
});
