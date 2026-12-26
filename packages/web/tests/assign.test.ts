/** @file Tests for giving tasks to people: lines, views, grouping, and drops. */

import assert from "node:assert/strict";

import { WorkspaceStates } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  TaskLineActions,
  Arranger,
  MoveActions,
  People,
  TableColumns,
  DEFAULT_DISPLAY,
  DropActions,
  ReadingContexts,
  ListEntries,
  ListMarkup,
  ViewResolver,
  TaskLines,
} from "../src/workspace/index.ts";
import { INBOX } from "./fakes.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

describe("assigning", () => {
  it("reads names in a task line and writes them back", () => {
    const ws = Workspaces.team();
    expect(ws.task("Pack").assigneeId).toBe("sam");
    expect(ws.task("Book").assigneeId).toBe("ana");
    const context = new ReadingContexts(ws.state).forLine(ws.now);
    expect(new TaskLines(ws.state).of(ws.task("Pack"), context)).toContain(
      "+Sam",
    );
    ws.run(
      new TaskLineActions(ws.context()).editLine(
        ws.task("Pack"),
        ws.draft("Pack #Trip"),
      ),
    );
    expect(ws.task("Pack").assigneeId).toBeNull();
  });

  it("ignores people without the project", () => {
    const ws = Workspaces.team();
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Alone"),
        Workspaces.noDefaults,
      ),
    );
    expect(
      new MoveActions(ws.context()).assign(ws.task("Alone"), "sam"),
    ).toStrictEqual([]);
    expect(
      new MoveActions(ws.context()).assign(ws.task("Pack"), "sam"),
    ).toStrictEqual([]);
  });

  it("keeps other people's tasks out of Today", () => {
    const ws = Workspaces.team();
    expect(new ViewResolver(ws.state).todayCount(ws.now)).toBe(2);
  });

  it("shows in the table and in the project's text", () => {
    const ws = Workspaces.team();
    const pack = ws.task("Pack");
    expect(
      TableColumns.cellText(
        "assignee",
        pack,
        ws.state,
        new ReadingContexts(ws.state).localDate(ws.now),
      ),
    ).toBe("Sam");
    const ref = { kind: "project", id: ws.projectId("Trip") } as const;
    const lines = ListMarkup.write(ListEntries.of(ref, ws.context())).split(
      "\n",
    );
    expect(lines.filter((line) => line.includes("+Sam"))).toHaveLength(1);
  });

  it("groups by person, and a drop gives the task to them", () => {
    const ws = Workspaces.team();
    const ref = { kind: "project", id: ws.projectId("Trip") } as const;
    const view = new Arranger({
      state: ws.state,
      today: new ReadingContexts(ws.state).localDate(ws.now),
    }).arrange(
      new ViewResolver(ws.state).resolve(ref, ws.now),
      { ...DEFAULT_DISPLAY, grouping: "assignee" },
      [],
    );
    expect(view.groups.map(({ title }) => title)).toStrictEqual([
      "Ana",
      "Sam",
      "Unassigned",
    ]);
    const [, sam] = view.groups;
    assert.ok(sam !== undefined, "No group for Sam");
    ws.run(
      new DropActions(ws.context()).one(ws.task("Plan"), undefined, sam, null),
    );
    expect(new People(ws.state).assigneeName(ws.task("Plan"))).toBe("Sam");
  });
});

describe("what the user may do", () => {
  it.each([
    ["owner", true, true],
    ["editor", true, true],
    ["commenter", false, true],
    ["viewer", false, false],
  ] as const)("as %s", (role, edits, comments) => {
    const ws = Workspaces.team();
    const id = ws.projectId("Trip");
    const own = ws.state.member.get("m-ana");
    assert.ok(own !== undefined, "No member");
    ws.state = WorkspaceStates.withChange(ws.state, {
      kind: "member",
      id: own.id,
      entity: { ...own, role },
    });
    expect(new People(ws.state).mayEdit(id)).toBe(edits);
    expect(new People(ws.state).mayComment(id)).toBe(comments);
  });

  it("is everything where nothing is shared", () => {
    const ws = new Workspace();
    expect(new People(ws.state).mayEdit(null)).toBe(true);
    expect(new People(ws.state).mayEdit(INBOX.id)).toBe(true);
    expect(new People(ws.state).mayComment(INBOX.id)).toBe(true);
  });
});
