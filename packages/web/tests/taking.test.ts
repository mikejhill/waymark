/** @file Tests for putting tasks in a place by hand. */

import type { Task } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  addFilter,
  ProjectActions,
  TaskLineActions,
  filtersTaking,
  ownFilters,
  putIn,
  takesByHand,
  type ViewRef,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, team, Workspace } from "./workspace-fixtures.ts";

/** A workspace with a project, and tasks written as lines. */
function seeded(...lines: string[]): Workspace {
  const ws = new Workspace();
  ws.run(new ProjectActions(ws.context()).add("Trail", null));
  for (const line of lines) {
    ws.run(new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS));
  }
  return ws;
}

/** Put the tasks with some titles in a place; returns what is said about it. */
function put(ws: Workspace, ref: ViewRef, ...titles: string[]): string {
  const result = putIn(
    ws.context(),
    titles.map((title) => ws.task(title)),
    ref,
  );
  if (!result.ok) {
    return result.error;
  }
  ws.run(result.commands);
  return result.label;
}

/** Put a task in a filter with a query, and give the task as it is then. */
function filtered(ws: Workspace, query: string, title: string): Task | string {
  const added = addFilter(ws.context(), "Mine", query);
  ws.run(added.ok ? added.commands : []);
  const id = ownFilters(ws.state)[0]?.id ?? "";
  const said = put(ws, { kind: "saved", id }, title);
  return said === "Moved to Mine" ? ws.task(title) : said;
}

describe("putIn", () => {
  it("moves tasks to a project, sub-tasks with their parents", () => {
    const ws = seeded("Boots", "Rope");
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Laces"), NO_DEFAULTS, {
        parentId: ws.task("Boots").id,
      }),
    );
    const ref = { kind: "project", id: ws.projectId("Trail") } as const;
    expect(put(ws, ref, "Boots", "Laces", "Rope")).toBe(
      "Moved 2 tasks to Trail",
    );
    expect(ws.task("Laces").projectId).toBe(ref.id);
    expect(ws.task("Laces").parentId).toBe(ws.task("Boots").id);
    expect(put(ws, ref, "Rope")).toBe("Already in Trail.");
    expect(put(ws, { kind: "builtin", id: "inbox" }, "Rope")).toBe(
      "Moved to Inbox",
    );
  });

  it("does not add to an archived project", () => {
    const ws = seeded("Boots");
    const id = ws.projectId("Trail");
    ws.run(new ProjectActions(ws.context()).setArchived(id, true));
    expect(put(ws, { kind: "project", id }, "Boots")).toBe(
      "You cannot add tasks to Trail.",
    );
  });

  it("makes tasks due today, and gives them a label", () => {
    const ws = seeded("Boots");
    expect(put(ws, { kind: "builtin", id: "today" }, "Boots")).toBe(
      "Moved to Today",
    );
    expect(ws.task("Boots").due?.date).toBe("2026-12-17");
    expect(put(ws, { kind: "label", name: "gear" }, "Boots")).toBe(
      "Added @gear to 1 task",
    );
    expect(put(ws, { kind: "label", name: "gear" }, "Boots")).toBe(
      "Already in @gear.",
    );
  });

  it("leaves other people's tasks out of Today", () => {
    const ws = team();
    expect(put(ws, { kind: "builtin", id: "today" }, "Pack")).toBe(
      "Today does not show tasks assigned to others.",
    );
  });

  it("changes what a filter asks for, and keeps the rest", () => {
    const ws = seeded("Boots @old tomorrow");
    expect(filtered(ws, "#Trail & @gear & p2 & !@old", "Boots")).toMatchObject({
      projectId: ws.projectId("Trail"),
      labels: ["gear"],
      priority: 2,
      due: { date: "2026-12-18" },
    });
  });

  it("takes the list of a filter that asks for the least", () => {
    const ws = seeded("Boots p2");
    expect(filtered(ws, "p1 & @gear, p2 & @gear", "Boots")).toMatchObject({
      priority: 2,
      labels: ["gear"],
    });
  });

  it("goes another way when a project is not there, or two have its name", () => {
    const query = "#Trail | @gear";
    const ws = seeded("Boots");
    ws.run(new ProjectActions(ws.context()).add("Trail", null));
    expect(filtered(ws, query, "Boots")).toMatchObject({
      projectId: "inbox",
      labels: ["gear"],
    });
    expect(filtered(seeded("Boots"), "#Gone | @gear", "Boots")).toMatchObject({
      labels: ["gear"],
    });
  });

  it("does not pick a project when an archived one has the same name", () => {
    const ws = seeded("Boots");
    ws.run(
      new ProjectActions(ws.context()).setArchived(ws.projectId("Trail"), true),
    );
    ws.run(new ProjectActions(ws.context()).add("Trail", null));
    expect(filtered(ws, "#Trail", "Boots")).toContain("cannot be set");
    expect(ws.task("Boots").projectId).toBe("inbox");
  });

  it("does not take labels off when it need not", () => {
    expect(
      filtered(
        seeded("Boots @important"),
        "(no labels | @gear) & @gear",
        "Boots",
      ),
    ).toMatchObject({ labels: ["important", "gear"] });
  });

  it("changes nothing when a filter cannot be met by hand", () => {
    const unmet = "What Mine finds cannot be set by moving a task there.";
    for (const query of [
      "overdue",
      "p1 & p2",
      "#Nowhere",
      "@gear & search: x",
    ]) {
      expect(filtered(seeded("Boots"), query, "Boots")).toBe(unmet);
    }
    expect(filtered(seeded("Boots"), "no date", "Boots")).toBe(
      "Already in Mine.",
    );
  });

  it("knows which filters can take tasks", () => {
    const ws = seeded("Boots");
    for (const [name, query] of [
      ["Gear", "@gear"],
      ["Late", "overdue"],
      ["Undated", "no date"],
    ] as const) {
      const added = addFilter(ws.context(), name, query);
      ws.run(added.ok ? added.commands : []);
    }
    const taking = filtersTaking(ws.context(), [ws.task("Boots")]);
    expect(taking.map(({ name }) => name)).toStrictEqual(["Gear"]);
  });

  it("offers only places that say what is in them", () => {
    expect(takesByHand({ kind: "builtin", id: "today" })).toBe(true);
    expect(takesByHand({ kind: "builtin", id: "upcoming" })).toBe(false);
    expect(takesByHand({ kind: "trash" })).toBe(false);
  });
});
