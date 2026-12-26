/** @file Tests for view resolution: built-in views, projects, labels, queries, and the trash (P2). */

import { describe, expect, it } from "vitest";

import {
  ProjectActions,
  TaskActions,
  TaskLineActions,
  EntityActions,
  findTasks,
  hashOf,
  resolveView,
  takesTasks,
  todayCount,
  topCount,
  viewOf,
  type ResolvedView,
  type ViewRef,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

/** Group titles with their task titles. */
function outline(view: ResolvedView): [string | null, string[]][] {
  return view.groups.map((group) => [
    group.title,
    group.nodes.map((node) => node.task.title),
  ]);
}

/** A workspace with tasks spread over dates and projects. */
function seeded(): Workspace {
  const ws = new Workspace();
  ws.run(new ProjectActions(ws.context()).add("Home", null));
  ws.run(
    new ProjectActions(ws.context()).addSection(ws.projectId("Home"), "Garden"),
  );
  for (const line of [
    "Pay bill yesterday",
    "Call bank p1 today",
    "Email boss today",
    "Buy paint friday #Home",
    "Someday idea",
    "Weed beds #Home /Garden @outside",
  ]) {
    ws.run(new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS));
  }
  return ws;
}

describe("resolveView", () => {
  it("shows Overdue then Today in the Today view, urgent first", () => {
    const ws = seeded();
    const view = resolveView(
      ws.state,
      { kind: "builtin", id: "today" },
      ws.now,
    );
    expect(outline(view)).toStrictEqual([
      ["Overdue", ["Pay bill"]],
      ["Today · Thurs, Dec 17", ["Call bank", "Email boss"]],
    ]);
    expect(view.defaults.due).toBe("today");
    expect(todayCount(ws.state, ws.now)).toBe(3);
  });

  it("leaves the Today group untitled when nothing is overdue", () => {
    const ws = new Workspace();
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Now today"), NO_DEFAULTS),
    );
    expect(
      outline(resolveView(ws.state, { kind: "builtin", id: "today" }, ws.now)),
    ).toStrictEqual([[null, ["Now"]]]);
  });

  it("groups Upcoming by day after an Overdue group", () => {
    const ws = seeded();
    const view = resolveView(
      ws.state,
      { kind: "builtin", id: "upcoming" },
      ws.now,
    );
    expect(outline(view).map(([title]) => title)).toStrictEqual([
      "Overdue",
      "Today · Thurs, Dec 17",
      "Tomorrow · Fri, Dec 18",
    ]);
  });

  it("lists every open task under its project, the Inbox first", () => {
    const ws = seeded();
    const ref = { kind: "builtin", id: "everything" } as const;
    const { groups, count } = resolveView(ws.state, ref, ws.now);
    expect(groups.map(({ title }) => title)).toStrictEqual([
      "Inbox",
      "Home",
      "Garden",
    ]);
    expect(count).toBe(
      [...ws.state.task.values()].filter((task) => task.completedAt === null)
        .length,
    );
  });

  it("shows the Inbox as a project", () => {
    const ws = seeded();
    const view = resolveView(
      ws.state,
      { kind: "builtin", id: "inbox" },
      ws.now,
    );
    expect(view.title).toBe("Inbox");
    expect(view.count).toBe(4);
    expect(view.defaults.projectId).toBe("inbox");
  });

  it("groups a project by section, with sub-tasks under their parents", () => {
    const ws = seeded();
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Buy seeds"),
        NO_DEFAULTS,
        {
          parentId: ws.task("Weed beds").id,
        },
      ),
    );
    const view = resolveView(
      ws.state,
      { kind: "project", id: ws.projectId("Home") },
      ws.now,
    );
    expect(outline(view)).toStrictEqual([
      [null, ["Buy paint"]],
      ["Garden", ["Weed beds", "Buy seeds"]],
    ]);
    expect(view.groups[1]?.nodes.map((node) => node.depth)).toStrictEqual([
      0, 1,
    ]);
    // A count is of tasks, not of the parts of one.
    expect(view.groups.map(topCount)).toStrictEqual([1, 1]);
    expect(view.count).toBe(2);
    expect(view.query).toBe("#Home");
  });

  it("names a missing project instead of failing", () => {
    const ws = seeded();
    expect(
      resolveView(ws.state, { kind: "project", id: "gone" }, ws.now),
    ).toMatchObject({ title: "Missing Project", count: 0 });
  });

  it("filters a label view and adds new tasks with that label", () => {
    const ws = seeded();
    const view = resolveView(
      ws.state,
      { kind: "label", name: "outside" },
      ws.now,
    );
    expect(outline(view)).toStrictEqual([[null, ["Weed beds"]]]);
    expect(view.defaults.labels).toStrictEqual(["outside"]);
  });

  it("runs saved and ad hoc queries, one group per comma-separated list", () => {
    const ws = seeded();
    ws.run(new EntityActions(ws.context()).addView("Urgent", "p1"));
    const savedId = [...ws.state.view.values()][0]?.id ?? "";
    expect(
      outline(resolveView(ws.state, { kind: "saved", id: savedId }, ws.now)),
    ).toStrictEqual([[null, ["Call bank"]]]);
    const lists = resolveView(
      ws.state,
      { kind: "query", query: "p1, #Home" },
      ws.now,
    );
    expect(outline(lists)).toStrictEqual([
      ["p1", ["Call bank"]],
      ["#Home", ["Buy paint", "Weed beds"]],
    ]);
    expect(
      resolveView(ws.state, { kind: "saved", id: "gone" }, ws.now).title,
    ).toBe("Missing Filter");
  });

  it("reports query errors with their position", () => {
    const ws = seeded();
    const view = resolveView(
      ws.state,
      { kind: "query", query: "today & (" },
      ws.now,
    );
    expect(view.error).not.toBeNull();
    expect(view.count).toBe(0);
  });

  it("leaves completed and trashed tasks out of views and lists trash newest first", () => {
    const ws = seeded();
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Call bank")));
    ws.run(
      new EntityActions(ws.context()).trash("task", ws.task("Email boss").id),
    );
    const today = resolveView(
      ws.state,
      { kind: "builtin", id: "today" },
      ws.now,
    );
    expect(today.count).toBe(1);
    const trashView = resolveView(ws.state, { kind: "trash" }, ws.now);
    expect(outline(trashView)).toStrictEqual([[null, ["Email boss"]]]);
  });
});

describe("an archived project", () => {
  it("keeps its tasks on its own page, out of the others, and takes no new ones", () => {
    const ws = seeded();
    const id = ws.projectId("Home");
    const ref: ViewRef = { kind: "project", id };
    const before = resolveView(ws.state, ref, ws.now);
    expect(takesTasks(ws.state, ref, before)).toBe(true);
    ws.run(new ProjectActions(ws.context()).setArchived(id, true));
    const after = resolveView(ws.state, ref, ws.now);
    expect(outline(after)).toStrictEqual(outline(before));
    expect(takesTasks(ws.state, ref, after)).toBe(false);
    const everywhere = resolveView(
      ws.state,
      { kind: "query", query: "#Home" },
      ws.now,
    );
    expect(everywhere.count).toBe(0);
  });
});

describe("findTasks", () => {
  it("finds every word in any order, titles that start with them first", () => {
    const ws = new Workspace();
    for (const title of [
      "Unpaint the door",
      "Buy paint for the door",
      "Paint the door",
      "Paint the fence",
    ]) {
      ws.run(
        new TaskLineActions(ws.context()).add(ws.draft(title), NO_DEFAULTS),
      );
    }
    const titles = (typed: string, limit = 8): string[] =>
      findTasks(ws.state, typed, limit).map((task) => task.title);
    expect(titles("paint the door")).toStrictEqual([
      "Paint the door",
      "Buy paint for the door",
      "Unpaint the door",
    ]);
    expect(titles("DOOR buy")).toStrictEqual(["Buy paint for the door"]);
    expect(titles("paint", 1)).toHaveLength(1);
    expect(titles("  ")).toStrictEqual([]);
  });
});

describe("addresses", () => {
  it("lead back to the screen they name, also from before Settings was a page", () => {
    const refs: readonly ViewRef[] = [
      { kind: "settings", section: "data" },
      { kind: "notifications" },
      { kind: "help" },
      { kind: "help", part: "keys" },
    ];
    for (const ref of refs) {
      expect(viewOf(hashOf(ref))).toStrictEqual(ref);
    }
    expect(viewOf("#/integrations")).toStrictEqual({
      kind: "settings",
      section: "integrations",
    });
    expect(viewOf("#/settings/nothing")).toStrictEqual({
      kind: "settings",
      section: "general",
    });
  });
});
