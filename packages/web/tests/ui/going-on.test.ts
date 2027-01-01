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
