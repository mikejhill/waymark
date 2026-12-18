/** @file Tests for giving tasks to people: lines, views, grouping, and drops. */

import type { Member } from "@waymark/core";
import { withChange } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  addProject,
  addTask,
  arrange,
  assign,
  assigneeName,
  cellText,
  DEFAULT_DISPLAY,
  dropTask,
  editTaskLine,
  lineContextFor,
  listEntries,
  localDate,
  resolveView,
  taskLineOf,
  todayCount,
} from "../src/workspace/index.js";

import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.js";

/** A workspace with a project shared between its user, Ana, and Sam. */
function team(): Workspace {
  const ws = new Workspace();
  ws.state = { ...ws.state, userId: "ana" };
  ws.run(addProject(ws.context(), "Trip", null));
  for (const [userId, name] of [
    ["ana", "Ana"],
    ["sam", "Sam"],
  ] as const) {
    const entity: Member = {
      id: `m-${userId}`,
      projectId: ws.projectId("Trip"),
      userId,
      name,
      role: userId === "ana" ? "owner" : "editor",
      createdAt: ws.now.toISOString(),
      updatedAt: ws.now.toISOString(),
      deletedAt: null,
    };
    ws.state = withChange(ws.state, { kind: "member", id: entity.id, entity });
  }
  for (const line of [
    "Pack today +Sam #Trip",
    "Book today +me #Trip",
    "Plan today #Trip",
  ]) {
    ws.run(addTask(ws.context(), ws.draft(line), NO_DEFAULTS));
  }
  return ws;
}

describe("assigning", () => {
  it("reads names in a task line and writes them back", () => {
    const ws = team();
    expect(ws.task("Pack").assigneeId).toBe("sam");
    expect(ws.task("Book").assigneeId).toBe("ana");
    const context = lineContextFor(ws.state, ws.now);
    expect(taskLineOf(ws.task("Pack"), ws.state, context)).toContain("+Sam");
    ws.run(editTaskLine(ws.context(), ws.task("Pack"), ws.draft("Pack #Trip")));
    expect(ws.task("Pack").assigneeId).toBeNull();
  });

  it("ignores people without the project", () => {
    const ws = team();
    ws.run(addTask(ws.context(), ws.draft("Alone"), NO_DEFAULTS));
    expect(assign(ws.context(), ws.task("Alone"), "sam")).toEqual([]);
    expect(assign(ws.context(), ws.task("Pack"), "sam")).toEqual([]);
  });

  it("keeps other people's tasks out of Today", () => {
    const ws = team();
    expect(todayCount(ws.state, ws.now)).toBe(2);
  });

  it("shows in the table and in the project's text", () => {
    const ws = team();
    const pack = ws.task("Pack");
    expect(cellText("assignee", pack, ws.state, localDate(ws.now))).toBe("Sam");
    const view = resolveView(
      ws.state,
      { kind: "project", id: ws.projectId("Trip") },
      ws.now,
    );
    const lines = listEntries(view, ws.context()).map(({ line }) => line);
    expect(lines.filter((line) => line.includes("+Sam"))).toHaveLength(1);
  });

  it("groups by person, and a drop gives the task to them", () => {
    const ws = team();
    const ref = { kind: "project", id: ws.projectId("Trip") } as const;
    const view = arrange(
      resolveView(ws.state, ref, ws.now),
      { ...DEFAULT_DISPLAY, grouping: "assignee" },
      [],
      { state: ws.state, today: localDate(ws.now) },
    );
    expect(view.groups.map(({ title }) => title)).toEqual([
      "Ana",
      "Sam",
      "Unassigned",
    ]);
    const [, sam] = view.groups;
    if (sam === undefined) {
      throw new Error("No group for Sam");
    }
    ws.run(dropTask(ws.context(), ws.task("Plan"), undefined, sam, null));
    expect(assigneeName(ws.state, ws.task("Plan"))).toBe("Sam");
  });
});
