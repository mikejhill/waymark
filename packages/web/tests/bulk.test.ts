/** @file Tests for bulk actions: one change applied to many tasks at once. */

import type { Task } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  ProjectActions,
  TaskActions,
  TaskLineActions,
  bulkComplete,
  bulkDelete,
  bulkLabel,
  bulkMove,
  bulkPriority,
  bulkDue,
  changeDue,
  dueFromPhrase,
  countOf,
  topmost,
  type BulkResult,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

/** A workspace with three Inbox tasks, the first with a sub-task. */
function seeded(): Workspace {
  const ws = new Workspace();
  for (const line of ["Pack bags", "Call taxi", "Book hotel"]) {
    ws.run(new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS));
  }
  ws.run(
    new TaskLineActions(ws.context()).add(ws.draft("Socks"), NO_DEFAULTS, {
      parentId: ws.task("Pack bags").id,
    }),
  );
  return ws;
}

/** The tasks with these titles. */
function tasks(ws: Workspace, ...titles: string[]): Task[] {
  return titles.map((title) => ws.task(title));
}

/** Run a successful bulk result and return its label. */
function apply(ws: Workspace, result: BulkResult): string {
  if (!result.ok) {
    throw new Error(result.error);
  }
  ws.run(result.commands);
  return result.label;
}

describe("bulk actions", () => {
  it("counts tasks in words", () => {
    expect(countOf(1)).toBe("1 task");
    expect(countOf(3)).toBe("3 tasks");
  });

  it("completes only the open tasks", () => {
    const ws = seeded();
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Call taxi")));
    const label = apply(
      ws,
      bulkComplete(ws.context(), tasks(ws, "Call taxi", "Book hotel")),
    );
    expect(label).toBe("Completed 1 task");
    expect(ws.task("Book hotel").completedAt).not.toBeNull();
  });

  it("sets one priority on every task", () => {
    const ws = seeded();
    const label = apply(
      ws,
      bulkPriority(ws.context(), tasks(ws, "Call taxi", "Book hotel"), 1),
    );
    expect(label).toBe("Set priority 1 on 2 tasks");
    expect(
      tasks(ws, "Call taxi", "Book hotel").map((t) => t.priority),
    ).toStrictEqual([1, 1]);
  });

  it("schedules tasks on a day, keeping each one's time, and clears them", () => {
    const ws = seeded();
    const both = (): Task[] => tasks(ws, "Call taxi", "Book hotel");
    const due = dueFromPhrase(ws.context(), "tomorrow 9am");
    if (due === null) {
      throw new Error("Not read as a date");
    }
    expect(apply(ws, bulkDue(ws.context(), both(), { kind: "due", due }))).toBe(
      "Scheduled 2 tasks",
    );
    ws.run(
      changeDue(ws.context(), ws.task("Book hotel"), {
        kind: "time",
        time: "14:30",
      }),
    );
    expect(
      apply(
        ws,
        bulkDue(ws.context(), both(), { kind: "day", date: "2026-12-24" }),
      ),
    ).toBe("Scheduled 2 tasks");
    expect(
      both().map((task) => [task.due?.date, task.due?.time]),
    ).toStrictEqual([
      ["2026-12-24", "09:00"],
      ["2026-12-24", "14:30"],
    ]);
    expect(apply(ws, bulkDue(ws.context(), both(), { kind: "none" }))).toBe(
      "Cleared the date of 2 tasks",
    );
    expect(both().map((task) => task.due)).toStrictEqual([null, null]);
  });

  it("moves tasks to a project, taking sub-tasks along", () => {
    const ws = seeded();
    ws.run(new ProjectActions(ws.context()).add("Trip", null));
    const trip = ws.projectId("Trip");
    const label = apply(
      ws,
      bulkMove(ws.context(), tasks(ws, "Pack bags", "Socks"), trip),
    );
    expect(label).toBe("Moved 1 task");
    expect(
      tasks(ws, "Pack bags", "Socks").map((t) => t.projectId),
    ).toStrictEqual([trip, trip]);
    expect(ws.task("Socks").parentId).toBe(ws.task("Pack bags").id);
  });

  it("lifts a marked sub-task out of a parent that stays behind", () => {
    const ws = seeded();
    ws.run(new ProjectActions(ws.context()).add("Trip", null));
    apply(ws, bulkMove(ws.context(), tasks(ws, "Socks"), ws.projectId("Trip")));
    expect(ws.task("Socks").parentId).toBeNull();
  });

  it("adds a label once, creating it when new", () => {
    const ws = seeded();
    apply(ws, bulkLabel(ws.context(), tasks(ws, "Call taxi"), "@calls"));
    const label = apply(
      ws,
      bulkLabel(ws.context(), tasks(ws, "Call taxi", "Book hotel"), "Calls"),
    );
    expect(label).toBe("Added @calls to 1 task");
    expect(
      tasks(ws, "Call taxi", "Book hotel").map((t) => t.labels),
    ).toStrictEqual([["calls"], ["calls"]]);
    expect(ws.state.label.size).toBe(1);
  });

  it("refuses a label with spaces", () => {
    const ws = seeded();
    expect(
      bulkLabel(ws.context(), tasks(ws, "Call taxi"), "two words"),
    ).toStrictEqual({
      ok: false,
      error: "A label is one word without spaces.",
    });
  });

  it("deletes parents with their sub-tasks as one entry each", () => {
    const ws = seeded();
    const marked = tasks(ws, "Pack bags", "Socks", "Call taxi");
    expect(topmost(ws.state, marked).map((task) => task.title)).toStrictEqual([
      "Pack bags",
      "Call taxi",
    ]);
    expect(apply(ws, bulkDelete(ws.context(), marked))).toBe("Deleted 2 tasks");
    expect(ws.task("Socks").deletedAt).not.toBeNull();
    expect(ws.task("Book hotel").deletedAt).toBeNull();
  });
});
