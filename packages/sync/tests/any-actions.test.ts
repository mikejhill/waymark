/** @file Tests that hold for any run of actions: each can be taken back, and touches nothing else. */

import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  CommandRunner,
  Undoing,
  type Command,
  type WorkspaceState,
} from "../src/index.ts";
import { Sample, T1 } from "./fixtures.ts";

/** A step that someone takes on one of a few tasks. */
interface Step {
  readonly on: string;
  readonly does: "delete" | "edit" | "label" | "rank";
  readonly value: string;
}

/** Takes steps in a workspace with a few tasks. */
class Steps {
  static readonly #ids = ["a", "b", "c"] as const;

  static readonly any: fc.Arbitrary<readonly Step[]> = fc.array(
    fc.record({
      on: fc.constantFrom(...Steps.#ids),
      does: fc.constantFrom("delete", "edit", "label", "rank"),
      value: fc.string({ minLength: 1, maxLength: 5, unit: "grapheme-ascii" }),
    }),
    { minLength: 1, maxLength: 10 },
  );

  /** The workspace before any step. */
  static begin(): WorkspaceState {
    return Sample.applyAll(
      Sample.seeded(),
      Steps.#ids.map((id) =>
        Sample.put({ kind: "task", value: Sample.task({ id, title: id }) }),
      ),
    );
  }

  /** The command for a step. */
  static command({ on, does, value }: Step): Command {
    if (does === "delete") {
      return {
        id: Sample.nextId(),
        type: "delete",
        at: T1,
        kind: "task",
        entityId: on,
      };
    }
    const changes = {
      edit: { title: `Task ${value}` },
      label: { labels: [`l${value.replaceAll(/\W/gu, "x")}`] },
      rank: { priority: value.length > 2 ? 1 : 2 } as const,
    }[does];
    return {
      id: Sample.nextId(),
      type: "update",
      at: T1,
      target: { kind: "task", id: on, changes },
    };
  }

  /** The tasks, without when they changed. */
  static tasks(state: WorkspaceState): readonly unknown[] {
    return [...state.task.values()].map((task) => ({ ...task, updatedAt: "" }));
  }
}

describe("any run of actions", () => {
  it("can be taken back step by step", () => {
    expect(() => {
      void fc.assert(
        fc.property(Steps.any, (steps) => {
          let state = Steps.begin();
          const done = steps.map((step) => {
            const from = state;
            const result = CommandRunner.applyTo(from, Steps.command(step));
            ({ state } = result);
            return { from, steps: Undoing.stepsOf(from, result.changes) };
          });
          for (const each of done.toReversed()) {
            state = Sample.applyAll(
              state,
              Undoing.commandsFor(state, each.steps, {
                now: new Date(T1),
                newId: () => Sample.nextId(),
              }),
            );
            expect(Steps.tasks(state)).toStrictEqual(Steps.tasks(each.from));
          }
        }),
      );
    }).not.toThrow();
  });

  it("does what each step says", () => {
    const after = Sample.applyAll(
      Steps.begin(),
      (["edit", "label", "rank"] as const).map((does) =>
        Steps.command({ on: "a", does, value: "x" }),
      ),
    );
    expect(after.task.get("a")).toMatchObject({
      title: "Task x",
      labels: ["lx"],
      priority: 2,
    });
  });

  it("leaves what it does not touch as it was", () => {
    expect(() => {
      void fc.assert(
        fc.property(Steps.any, (steps) => {
          const before = Steps.begin();
          const after = Sample.applyAll(
            before,
            steps.map((step) => Steps.command(step)),
          );
          const touched = new Set(steps.map(({ on }) => on));
          const rest = [...before.task.values()].filter(
            ({ id }) => !touched.has(id),
          );
          expect(rest.map(({ id }) => after.task.get(id))).toStrictEqual(rest);
        }),
      );
    }).not.toThrow();
  });
});
