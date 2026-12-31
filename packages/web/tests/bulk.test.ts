/** @file Tests for bulk actions: one change applied to many tasks at once. */

import assert from "node:assert/strict";

import { Dates, type Task } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  ProjectActions,
  TaskActions,
  TaskLineActions,
  BulkActions,
  FieldActions,
  MoveActions,
  type BulkResult,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Fills a workspace, and changes several of its tasks. */
class Packing {
  /** A workspace with three Inbox tasks, the first with a sub-task. */
  static seeded(): Workspace {
    const ws = new Workspace();
    for (const line of ["Pack bags", "Call taxi", "Book hotel"]) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Socks"),
        Workspaces.noDefaults,
        {
          parentId: ws.task("Pack bags").id,
        },
      ),
    );
    return ws;
  }

  /** The tasks with these titles. */
  static tasks(ws: Workspace, ...titles: string[]): Task[] {
    return titles.map((title) => ws.task(title));
  }

  /** Run a successful bulk result and return its label. */
  static apply(ws: Workspace, result: BulkResult): string {
    if (!result.ok) {
      throw new Error(result.error);
    }
    ws.run(result.commands);
    return result.label;
  }
}

describe("bulk actions", () => {
  it("counts tasks in words", () => {
    expect(BulkActions.countOf(1)).toBe("1 task");
    expect(BulkActions.countOf(3)).toBe("3 tasks");
  });

  it("completes a repeating task as of an earlier day, and says where it goes", () => {
    const ws = new Workspace();
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Descale every! 7 days"),
        Workspaces.noDefaults,
      ),
    );
    const result = new BulkActions(ws.context()).completeOn(
      [ws.task("Descale")],
      Dates.of(2026, 12, 14),
    );
    expect(result).toMatchObject({
      ok: true,
      label: "Completed 1 task on Mon, Dec 14; next on Mon, Dec 21",
    });
    Packing.apply(ws, result);
    expect(ws.task("Descale")).toMatchObject({
      completedAt: null,
      completionCount: 1,
      due: { date: "2026-12-21" },
    });
  });

  it("completes nothing on a day to come", () => {
    const ws = Packing.seeded();
    expect(
      new BulkActions(ws.context()).completeOn(
        [ws.task("Book hotel")],
        Dates.of(2026, 12, 18),
      ),
    ).toMatchObject({ ok: false });
  });

  it("completes only the open tasks", () => {
    const ws = Packing.seeded();
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Call taxi")));
    const label = Packing.apply(
      ws,
      new BulkActions(ws.context()).complete(
        Packing.tasks(ws, "Call taxi", "Book hotel"),
      ),
    );
    expect(label).toBe("Completed 1 task");
    expect(ws.task("Book hotel").completedAt).not.toBeNull();
  });

  it("sets one priority on every task", () => {
    const ws = Packing.seeded();
    const label = Packing.apply(
      ws,
      new BulkActions(ws.context()).setPriority(
        Packing.tasks(ws, "Call taxi", "Book hotel"),
        1,
      ),
    );
    expect(label).toBe("Set priority 1 on 2 tasks");
    expect(
      Packing.tasks(ws, "Call taxi", "Book hotel").map((t) => t.priority),
    ).toStrictEqual([1, 1]);
  });

  it("schedules tasks on a day, keeping each one's time, and clears them", () => {
    const ws = Packing.seeded();
    const both = (): Task[] => Packing.tasks(ws, "Call taxi", "Book hotel");
    const due = new FieldActions(ws.context()).dueFromPhrase("tomorrow 9am");
    assert.ok(due !== null, "Not read as a date");
    expect(
      Packing.apply(
        ws,
        new BulkActions(ws.context()).setDue(both(), { kind: "due", due }),
      ),
    ).toBe("Scheduled 2 tasks");
    ws.run(
      new FieldActions(ws.context()).changeDue(ws.task("Book hotel"), {
        kind: "time",
        time: "14:30",
      }),
    );
    expect(
      Packing.apply(
        ws,
        new BulkActions(ws.context()).setDue(both(), {
          kind: "day",
          date: "2026-12-24",
        }),
      ),
    ).toBe("Scheduled 2 tasks");
    expect(
      both().map((task) => [task.due?.date, task.due?.time]),
    ).toStrictEqual([
      ["2026-12-24", "09:00"],
      ["2026-12-24", "14:30"],
    ]);
    expect(
      Packing.apply(
        ws,
        new BulkActions(ws.context()).setDue(both(), { kind: "none" }),
      ),
    ).toBe("Cleared the date of 2 tasks");
    expect(both().map((task) => task.due)).toStrictEqual([null, null]);
  });

  it("moves tasks to a project, taking sub-tasks along", () => {
    const ws = Packing.seeded();
    ws.run(new ProjectActions(ws.context()).add("Trip", null));
    const trip = ws.projectId("Trip");
    const label = Packing.apply(
      ws,
      new BulkActions(ws.context()).move(
        Packing.tasks(ws, "Pack bags", "Socks"),
        trip,
      ),
    );
    expect(label).toBe("Moved 1 task");
    expect(
      Packing.tasks(ws, "Pack bags", "Socks").map((t) => t.projectId),
    ).toStrictEqual([trip, trip]);
    expect(ws.task("Socks").parentId).toBe(ws.task("Pack bags").id);
  });

  it("lifts a marked sub-task out of a parent that stays behind", () => {
    const ws = Packing.seeded();
    ws.run(new ProjectActions(ws.context()).add("Trip", null));
    Packing.apply(
      ws,
      new BulkActions(ws.context()).move(
        Packing.tasks(ws, "Socks"),
        ws.projectId("Trip"),
      ),
    );
    expect(ws.task("Socks").parentId).toBeNull();
  });

  it("adds a label once, creating it when new", () => {
    const ws = Packing.seeded();
    Packing.apply(
      ws,
      new BulkActions(ws.context()).label(
        Packing.tasks(ws, "Call taxi"),
        "@calls",
      ),
    );
    const label = Packing.apply(
      ws,
      new BulkActions(ws.context()).label(
        Packing.tasks(ws, "Call taxi", "Book hotel"),
        "Calls",
      ),
    );
    expect(label).toBe("Added @calls to 1 task");
    expect(
      Packing.tasks(ws, "Call taxi", "Book hotel").map((t) => t.labels),
    ).toStrictEqual([["calls"], ["calls"]]);
    expect(ws.state.label.size).toBe(1);
  });

  it("refuses a label with spaces", () => {
    const ws = Packing.seeded();
    expect(
      new BulkActions(ws.context()).label(
        Packing.tasks(ws, "Call taxi"),
        "two words",
      ),
    ).toStrictEqual({
      ok: false,
      error: "A label is one word without spaces.",
    });
  });

  it("deletes parents with their sub-tasks as one entry each", () => {
    const ws = Packing.seeded();
    const marked = Packing.tasks(ws, "Pack bags", "Socks", "Call taxi");
    expect(
      MoveActions.topmost(ws.state, marked).map((task) => task.title),
    ).toStrictEqual(["Pack bags", "Call taxi"]);
    expect(
      Packing.apply(ws, new BulkActions(ws.context()).delete(marked)),
    ).toBe("Deleted 2 tasks");
    expect(ws.task("Socks").deletedAt).not.toBeNull();
    expect(ws.task("Book hotel").deletedAt).toBeNull();
  });
});
