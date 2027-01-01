/** @file Tests for which task the keys go on from once others are completed. */

import { describe, expect, it } from "vitest";

import { GoingOn } from "../../src/ui/going-on.ts";
import { Screen } from "./screen.ts";

/** Names the task to go on from in an Inbox with sub-tasks and a section. */
class Going {
  /**
   *
   */
  /** The title of that task, after the named ones are gone. */
  static from(...gone: readonly string[]): string | undefined {
    const screen = Screen.inbox(
      ["Loose", "Trip", "Pack", "Book", "Sweep /Jibs", "Oil /Jibs"],
      ["Jibs"],
    );
    const { ws } = screen;
    const trip = ws.task("Trip");
    const tasks = new Map(ws.state.task);
    for (const title of ["Pack", "Book"]) {
      const task = ws.task(title);
      tasks.set(task.id, { ...task, parentId: trip.id });
    }
    ws.state = { ...ws.state, task: tasks };
    return GoingOn.after(
      screen.stops,
      new Set(gone.map((title) => ws.task(title).id)),
    )?.title;
  }
}

describe("GoingOn", () => {
  it("stays in the section where a list has no headings, and passes over what is done", () => {
    const screen = Screen.inbox(
      ["Hull /Jibs", "Mast /Jibs", "Rope /Jibs", "Loose"],
      ["Jibs"],
    );
    const { ws } = screen;
    const rope = ws.task("Rope");
    const stops = screen.stops
      .filter(({ kind }) => kind === "task")
      .map((stop) =>
        stop.kind === "task" && stop.task.id === rope.id
          ? { ...stop, task: { ...rope, completedAt: rope.createdAt } }
          : stop,
      )
      // Sorted by name, say, with the loose one right after.
      .toSorted(
        (a, b) =>
          Number(a.kind === "task" && a.task.title === "Loose") -
          Number(b.kind === "task" && b.task.title === "Loose"),
      );
    expect(GoingOn.after(stops, new Set([ws.task("Mast").id]))?.title).toBe(
      "Hull",
    );
  });

  it.each([
    [["Pack"], "Book"],
    [["Book"], "Pack"],
    [["Pack", "Book"], "Trip"],
    // With its sub-tasks, so none of them is left to go to.
    [["Trip"], "Loose"],
    [["Loose"], "Trip"],
    [["Sweep"], "Oil"],
    [["Oil"], "Sweep"],
    [["Sweep", "Oil"], "Trip"],
    [["Loose", "Trip", "Sweep", "Oil"], undefined],
    [[], undefined],
  ] as const)("goes on after %j with %s", (gone, next) => {
    expect(Going.from(...gone)).toBe(next);
  });
});
