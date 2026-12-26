/** @file Tests for giving tasks to people: lines, views, grouping, and drops. */

import { WorkspaceStates } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  TaskLineActions,
  arrange,
  assign,
  assigneeName,
  cellText,
  DEFAULT_DISPLAY,
  dropTask,
  ReadingContexts,
  listEntries,
  writeList,
  mayComment,
  mayEdit,
  resolveView,
  taskLineOf,
  todayCount,
} from "../src/workspace/index.ts";
import { INBOX } from "./fakes.ts";
import { NO_DEFAULTS, team, Workspace } from "./workspace-fixtures.ts";

describe("assigning", () => {
  it("reads names in a task line and writes them back", () => {
    const ws = team();
    expect(ws.task("Pack").assigneeId).toBe("sam");
    expect(ws.task("Book").assigneeId).toBe("ana");
    const context = new ReadingContexts(ws.state).forLine(ws.now);
    expect(taskLineOf(ws.task("Pack"), ws.state, context)).toContain("+Sam");
    ws.run(
      new TaskLineActions(ws.context()).editLine(
        ws.task("Pack"),
        ws.draft("Pack #Trip"),
      ),
    );
    expect(ws.task("Pack").assigneeId).toBeNull();
  });

  it("ignores people without the project", () => {
    const ws = team();
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Alone"), NO_DEFAULTS),
    );
    expect(assign(ws.context(), ws.task("Alone"), "sam")).toStrictEqual([]);
    expect(assign(ws.context(), ws.task("Pack"), "sam")).toStrictEqual([]);
  });

  it("keeps other people's tasks out of Today", () => {
    const ws = team();
    expect(todayCount(ws.state, ws.now)).toBe(2);
  });

  it("shows in the table and in the project's text", () => {
    const ws = team();
    const pack = ws.task("Pack");
    expect(
      cellText(
        "assignee",
        pack,
        ws.state,
        new ReadingContexts(ws.state).localDate(ws.now),
      ),
    ).toBe("Sam");
    const ref = { kind: "project", id: ws.projectId("Trip") } as const;
    const lines = writeList(listEntries(ref, ws.context())).split("\n");
    expect(lines.filter((line) => line.includes("+Sam"))).toHaveLength(1);
  });

  it("groups by person, and a drop gives the task to them", () => {
    const ws = team();
    const ref = { kind: "project", id: ws.projectId("Trip") } as const;
    const view = arrange(
      resolveView(ws.state, ref, ws.now),
      { ...DEFAULT_DISPLAY, grouping: "assignee" },
      [],
      {
        state: ws.state,
        today: new ReadingContexts(ws.state).localDate(ws.now),
      },
    );
    expect(view.groups.map(({ title }) => title)).toStrictEqual([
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

describe("what the user may do", () => {
  it.each([
    ["owner", true, true],
    ["editor", true, true],
    ["commenter", false, true],
    ["viewer", false, false],
  ] as const)("as %s", (role, edits, comments) => {
    const ws = team();
    const id = ws.projectId("Trip");
    const own = ws.state.member.get("m-ana");
    if (own === undefined) {
      throw new Error("No member");
    }
    ws.state = WorkspaceStates.withChange(ws.state, {
      kind: "member",
      id: own.id,
      entity: { ...own, role },
    });
    expect(mayEdit(ws.state, id)).toBe(edits);
    expect(mayComment(ws.state, id)).toBe(comments);
  });

  it("is everything where nothing is shared", () => {
    const ws = new Workspace();
    expect(mayEdit(ws.state, null)).toBe(true);
    expect(mayEdit(ws.state, INBOX.id)).toBe(true);
    expect(mayComment(ws.state, INBOX.id)).toBe(true);
  });
});
