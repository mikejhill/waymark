/** @file Tests for putting tasks in a place by hand. */

import type { Task } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  FilterActions,
  ProjectActions,
  TaskLineActions,
  Taking,
  Ordering,
  type ViewRef,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Fills a workspace, and puts tasks into its views. */
class Trail {
  /** A workspace with a project, and tasks written as lines. */
  static seeded(...lines: string[]): Workspace {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Trail", null));
    for (const line of lines) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    return ws;
  }

  /** Put the tasks with some titles in a place; returns what is said about it. */
  static put(ws: Workspace, ref: ViewRef, ...titles: string[]): string {
    const result = new Taking(ws.context()).putIn(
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
  static filtered(ws: Workspace, query: string, title: string): Task | string {
    const added = new FilterActions(ws.context()).add("Mine", query);
    ws.run(added.ok ? added.commands : []);
    const id = new Ordering(ws.state).ownFilters()[0]?.id ?? "";
    const said = Trail.put(ws, { kind: "saved", id }, title);
    return said === "Moved to Mine" ? ws.task(title) : said;
  }
}

describe("putIn", () => {
  it("moves tasks to a project, sub-tasks with their parents", () => {
    const ws = Trail.seeded("Boots", "Rope");
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Laces"),
        Workspaces.noDefaults,
        {
          parentId: ws.task("Boots").id,
        },
      ),
    );
    const ref = { kind: "project", id: ws.projectId("Trail") } as const;
    expect(Trail.put(ws, ref, "Boots", "Laces", "Rope")).toBe(
      "Moved 2 tasks to Trail",
    );
    expect(ws.task("Laces").projectId).toBe(ref.id);
    expect(ws.task("Laces").parentId).toBe(ws.task("Boots").id);
    expect(Trail.put(ws, ref, "Rope")).toBe("Already in Trail.");
    expect(Trail.put(ws, { kind: "builtin", id: "inbox" }, "Rope")).toBe(
      "Moved to Inbox",
    );
  });

  it("does not add to an archived project", () => {
    const ws = Trail.seeded("Boots");
    const id = ws.projectId("Trail");
    ws.run(new ProjectActions(ws.context()).setArchived(id, true));
    expect(Trail.put(ws, { kind: "project", id }, "Boots")).toBe(
      "You cannot add tasks to Trail.",
    );
  });

  it("makes tasks due today, and gives them a label", () => {
    const ws = Trail.seeded("Boots");
    expect(Trail.put(ws, { kind: "builtin", id: "today" }, "Boots")).toBe(
      "Moved to Today",
    );
    expect(ws.task("Boots").due?.date).toBe("2026-12-17");
    expect(Trail.put(ws, { kind: "label", name: "gear" }, "Boots")).toBe(
      "Added @gear to 1 task",
    );
    expect(Trail.put(ws, { kind: "label", name: "gear" }, "Boots")).toBe(
      "Already in @gear.",
    );
  });

  it("leaves other people's tasks out of Today", () => {
    const ws = Workspaces.team();
    expect(Trail.put(ws, { kind: "builtin", id: "today" }, "Pack")).toBe(
      "Today does not show tasks assigned to others.",
    );
  });

  it("changes what a filter asks for, and keeps the rest", () => {
    const ws = Trail.seeded("Boots @old tomorrow");
    expect(
      Trail.filtered(ws, "#Trail & @gear & p2 & !@old", "Boots"),
    ).toMatchObject({
      projectId: ws.projectId("Trail"),
      labels: ["gear"],
      priority: 2,
      due: { date: "2026-12-18" },
    });
  });

  it("takes the list of a filter that asks for the least", () => {
    const ws = Trail.seeded("Boots p2");
    expect(Trail.filtered(ws, "p1 & @gear, p2 & @gear", "Boots")).toMatchObject(
      {
        priority: 2,
        labels: ["gear"],
      },
    );
  });

  it("goes another way when a project is not there, or two have its name", () => {
    const query = "#Trail | @gear";
    const ws = Trail.seeded("Boots");
    ws.run(new ProjectActions(ws.context()).add("Trail", null));
    expect(Trail.filtered(ws, query, "Boots")).toMatchObject({
      projectId: "inbox",
      labels: ["gear"],
    });
    expect(
      Trail.filtered(Trail.seeded("Boots"), "#Gone | @gear", "Boots"),
    ).toMatchObject({
      labels: ["gear"],
    });
  });

  it("does not pick a project when an archived one has the same name", () => {
    const ws = Trail.seeded("Boots");
    ws.run(
      new ProjectActions(ws.context()).setArchived(ws.projectId("Trail"), true),
    );
    ws.run(new ProjectActions(ws.context()).add("Trail", null));
    expect(Trail.filtered(ws, "#Trail", "Boots")).toContain("cannot be set");
    expect(ws.task("Boots").projectId).toBe("inbox");
  });

  it("does not take labels off when it need not", () => {
    expect(
      Trail.filtered(
        Trail.seeded("Boots @important"),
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
      expect(Trail.filtered(Trail.seeded("Boots"), query, "Boots")).toBe(unmet);
    }
    expect(Trail.filtered(Trail.seeded("Boots"), "no date", "Boots")).toBe(
      "Already in Mine.",
    );
  });

  it("knows which filters can take tasks", () => {
    const ws = Trail.seeded("Boots");
    for (const [name, query] of [
      ["Gear", "@gear"],
      ["Late", "overdue"],
      ["Undated", "no date"],
    ] as const) {
      const added = new FilterActions(ws.context()).add(name, query);
      ws.run(added.ok ? added.commands : []);
    }
    const taking = new Taking(ws.context()).filtersTaking([ws.task("Boots")]);
    expect(taking.map(({ name }) => name)).toStrictEqual(["Gear"]);
  });

  it("offers only places that say what is in them", () => {
    expect(Taking.takesByHand({ kind: "builtin", id: "today" })).toBe(true);
    expect(Taking.takesByHand({ kind: "builtin", id: "upcoming" })).toBe(false);
    expect(Taking.takesByHand({ kind: "trash" })).toBe(false);
  });
});
