/** @file Tests for the focus of a day: what is in it, and when it ends. */

import type { PlainDate, Task } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  CommandRunner,
  FocusMarks,
  Undoing,
  type Command,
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

  it("leaves out a deleted task until it is restored", () => {
    const value = Focused.with(Focused.one);
    const gone = { ...Focused.one, deletedAt: T0 };
    expect(new FocusMarks(Focused.having(value, [gone]), TODAY).has(gone)).toBe(
      false,
    );
  });

  it("is not replaced by an earlier day's that was sent late", () => {
    const today = Focused.with(Focused.one);
    const earlier = today.replace("2026-12-17", "2026-12-16");
    const state = Focused.having(null);
    const put = (value: string, at: string): Command =>
      Sample.put({
        kind: "setting",
        value: {
          id: "focus",
          value,
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
        },
      });
    const update = (value: string, at: string): Command => ({
      id: "u",
      type: "update",
      at,
      target: { kind: "setting", id: "focus", changes: { value } },
    });
    const kept = (...commands: readonly Command[]): string | undefined =>
      Sample.applyAll(state, commands).setting.get("focus")?.value;
    const [night, morning, noon] = [
      "2026-12-16T22:00:00.000Z",
      "2026-12-17T08:00:00.000Z",
      "2026-12-17T12:00:00.000Z",
    ] as const;
    expect(kept(put(today, morning), update(earlier, night))).toBe(today);
    expect(kept(put(today, morning), put(earlier, night))).toBe(today);
    // An undo is made after what it takes back.
    expect(kept(put(today, morning), update(earlier, noon))).toBe(earlier);
    expect(kept(put(earlier, night), update(today, morning))).toBe(today);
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
});

describe("undoing a choice of focus", () => {
  const DAY = "2026-12-17";
  const at = (hour: string, day = DAY): string => `${day}T${hour}:00:00.000Z`;
  const choose = (value: string, when: string): Command =>
    Sample.put({
      kind: "setting",
      value: {
        id: "focus",
        value,
        createdAt: when,
        updatedAt: when,
        deletedAt: null,
      },
    });
  /** The commands that undo a choice, much later, on the device it was made on. */
  const undoOf = (before: WorkspaceState, command: Command): Command[] => {
    const { state, changes } = CommandRunner.applyTo(before, command);
    return Undoing.commandsFor(state, Undoing.stepsOf(before, changes), {
      now: new Date("2026-12-19T12:00:00.000Z"),
      newId: () => Sample.nextId(),
    });
  };
  const chosen = Focused.with(Focused.one);
  const earlier = chosen.replace(DAY, "2026-12-16");
  const later = Focused.with(Focused.two).replace(DAY, "2026-12-18");
  const kept = (
    before: WorkspaceState,
    commands: readonly Command[],
  ): string | undefined =>
    Sample.applyAll(before, commands).setting.get("focus")?.value;

  it.each([
    ["the first ever", Focused.having(null)],
    ["the first of the day", Focused.having(earlier)],
  ])("leaves the day open after %s", (_name, before) => {
    const command = choose(chosen, at("08"));
    const state = Sample.applyAll(before, [
      command,
      ...undoOf(before, command),
    ]);
    const marks = new FocusMarks(state, TODAY);
    expect(marks.ids().size).toBe(0);
    expect(marks.isSettled()).toBe(false);
    const again = Focused.having(marks.valueWith([], true));
    expect(new FocusMarks(again, TODAY).isSettled()).toBe(true);
  });

  it("brings back what was chosen before on the same day", () => {
    const before = Focused.having(chosen);
    const command = choose(Focused.with(Focused.two), at("08"));
    expect(kept(before, [command, ...undoOf(before, command)])).toBe(chosen);
  });

  it.each([
    ["the first ever", Focused.having(null)],
    ["the first of the day", Focused.having(earlier)],
    ["a second one", Focused.having(Focused.with(Focused.two))],
  ])("has the choice again when that is taken back, after %s", (_n, before) => {
    const command = choose(chosen, at("08"));
    const made = Sample.applyAll(before, [command]);
    const [undo] = undoOf(before, command);
    expect(undo).toBeDefined();
    const redo = undo === undefined ? [] : undoOf(made, undo);
    expect(kept(made, [...(undo === undefined ? [] : [undo]), ...redo])).toBe(
      chosen,
    );
  });

  it.each([
    ["the first ever", Focused.having(null)],
    ["the first of the day", Focused.having(earlier)],
    ["a second one of the day", Focused.having(Focused.with(Focused.two))],
  ])("leaves a later day as another device set it, after %s", (_n, before) => {
    const command = choose(chosen, at("08"));
    const undo = undoOf(before, command);
    expect(undo).toHaveLength(1);
    const elsewhere = choose(later, at("07", "2026-12-18"));
    expect(kept(before, [elsewhere, command, ...undo])).toBe(later);
    expect(kept(before, [command, elsewhere, ...undo])).toBe(later);
  });

  it("does nothing once something else was chosen", () => {
    const before = Focused.having(null);
    const command = choose(chosen, at("08"));
    const { state, changes } = CommandRunner.applyTo(before, command);
    const since = Sample.applyAll(state, [choose(later, at("09"))]);
    expect(
      Undoing.commandsFor(since, Undoing.stepsOf(before, changes), {
        now: new Date(at("10")),
        newId: () => Sample.nextId(),
      }),
    ).toStrictEqual([]);
  });
});

describe("the size of the focus", () => {
  const many = (count: number, from = 0): Task[] =>
    Array.from({ length: count }, (_, index) =>
      Sample.task({
        id: `0190b0b0-0000-7000-8000-${String(from + index).padStart(12, "0")}`,
      }),
    );

  it("refuses what is too much, and lets go of nothing", () => {
    const first = many(190);
    const state = Focused.having(null, [...first, ...many(10, 190)]);
    const full = Sample.applyAll(state, [
      Sample.put({
        kind: "setting",
        value: {
          id: "focus",
          value: new FocusMarks(state, TODAY).valueWith(first, true),
          createdAt: T0,
          updatedAt: T0,
          deletedAt: null,
        },
      }),
    ]);
    const marks = new FocusMarks(full, TODAY);
    expect(marks.ids().size).toBe(190);
    expect(() =>
      CommandRunner.applyTo(full, {
        id: "u",
        type: "update",
        at: T0,
        target: {
          kind: "setting",
          id: "focus",
          changes: { value: marks.valueWith(many(10, 190), true) },
        },
      }),
    ).toThrow("That is too much to focus on in one day.");
  });

  it("tells tasks apart whose ids start the same", () => {
    const tasks = [Sample.task({ id: "job" }), Sample.task({ id: "job/sub" })];
    const [job, sub] = tasks;
    const marks = new FocusMarks(
      Focused.having(Focused.with(...tasks.slice(1)), tasks),
      TODAY,
    );
    expect(tasks.map((task) => marks.has(task))).toStrictEqual([false, true]);
    expect([job?.id, [...marks.ids()]]).toStrictEqual(["job", [sub?.id]]);
  });
});
