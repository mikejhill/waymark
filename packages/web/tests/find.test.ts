/** @file Tests for what a search finds, and in which order. */

import { describe, expect, it } from "vitest";

import {
  LabelNames,
  ProjectActions,
  TaskLineActions,
  EntityActions,
  find,
  hashOf,
  markedParts,
  scopeOf,
  taskFindKey,
  type FindRequest,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

/** A workspace with a few of everything. */
function filled(): Workspace {
  const ws = new Workspace();
  for (const name of ["Garden", "House", "Old Shed"]) {
    ws.run(new ProjectActions(ws.context()).add(name, null));
  }
  for (const name of ["calls", "garden-tools", "home"]) {
    ws.run(new LabelNames(ws.context()).add(name));
  }
  ws.run(
    new EntityActions(ws.context()).addView(
      "Garden This Week",
      "#Garden & 7 days",
    ),
  );
  for (const line of ["Rake the garden", "Garden chairs", "Pay rent p1"]) {
    ws.run(new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS));
  }
  ws.run(
    new ProjectActions(ws.context()).setArchived(
      ws.projectId("Old Shed"),
      true,
    ),
  );
  return ws;
}

/** What a search shows, as headings with titles. */
function shown(
  ws: Workspace,
  typed: string,
  more: Partial<FindRequest> = {},
): Record<string, string[]> {
  const groups = find({
    state: ws.state,
    typed,
    recent: [],
    whole: new Set(),
    ...more,
  });
  return Object.fromEntries(
    groups.map(({ title, items }) => [title, items.map((each) => each.title)]),
  );
}

describe("find", () => {
  it("begins with what was open lately, pages, favorites, and commands", () => {
    const ws = filled();
    ws.run(
      new EntityActions(ws.context()).toggleFavorite(
        "project",
        ws.projectId("House"),
      ),
    );
    const rent = ws.task("Pay rent");
    const recent = [
      hashOf({ kind: "builtin", id: "today" }),
      taskFindKey(rent.id),
      "#/project/gone",
      hashOf({ kind: "project", id: ws.projectId("Garden") }),
    ];
    const groups = shown(ws, "", { recent });
    expect(Object.keys(groups)).toStrictEqual([
      "Recent",
      "Go To",
      "Favorites",
      "Commands",
    ]);
    expect(groups["Recent"]).toStrictEqual(["Pay rent", "Garden"]);
    expect(groups["Favorites"]).toStrictEqual(["House"]);
    expect(groups["Go To"]).toContain("Today");
  });

  it("shows the keys that do the same", () => {
    const groups = find({
      state: filled().state,
      typed: "",
      recent: [],
      whole: new Set(),
    });
    const keys = groups.flatMap(({ items }) =>
      items.map((each) => [each.title, each.keys]),
    );
    expect(keys).toContainEqual(["Inbox", "G then I"]);
    expect(keys).toContainEqual(["Add a Task", "N"]);
    expect(keys).toContainEqual(["Keyboard Shortcuts", "?"]);
  });

  it("puts the heading with the closest fit first, and tasks among equals", () => {
    const ws = filled();
    expect(Object.keys(shown(ws, "garden"))).toStrictEqual([
      "Projects",
      "Tasks",
      "Labels",
      "Filters",
    ]);
    expect(shown(ws, "garden")["Tasks"]).toStrictEqual([
      "Garden chairs",
      "Rake the garden",
    ]);
    expect(Object.keys(shown(ws, "gard"))[0]).toBe("Tasks");
  });

  it("puts what was open lately first among equals", () => {
    const ws = filled();
    ws.run(new ProjectActions(ws.context()).add("Garage", null));
    const recent = [hashOf({ kind: "project", id: ws.projectId("Garage") })];
    expect(shown(ws, "gar")["Projects"]).toStrictEqual(["Garden", "Garage"]);
    expect(shown(ws, "gar", { recent })["Projects"]).toStrictEqual([
      "Garage",
      "Garden",
    ]);
  });

  it("finds a setting by where it is", () => {
    const groups = shown(filled(), "settings data");
    expect(Object.entries(groups)).toStrictEqual([["Settings", ["Your Data"]]]);
  });

  it("finds a phrase in quotes", () => {
    const groups = shown(filled(), '"rake the"');
    expect(Object.entries(groups)).toStrictEqual([
      ["Tasks", ["Rake the garden"]],
    ]);
  });

  it("keeps to one kind after its sign, and lists all of it", () => {
    const ws = filled();
    expect(Object.entries(shown(ws, "#"))).toStrictEqual([
      ["Projects", ["Garden", "House", "Old Shed"]],
    ]);
    expect(Object.entries(shown(ws, "@ga"))).toStrictEqual([
      ["Labels", ["garden-tools"]],
    ]);
    expect(shown(ws, "> new")["Commands"]).toStrictEqual([
      "New Project",
      "New Filter",
      "New Label",
      "New Team",
    ]);
    expect(shown(ws, "#nothing")).toStrictEqual({});
  });

  it("shows the first of many, and all when asked", () => {
    const ws = new Workspace();
    for (const number of [1, 2, 3, 4, 5, 6, 7]) {
      ws.run(
        new ProjectActions(ws.context()).add(`Trip ${String(number)}`, null),
      );
    }
    const first = find({
      state: ws.state,
      typed: "trip",
      recent: [],
      whole: new Set(),
    });
    expect(first[0]).toMatchObject({ title: "Projects", total: 7 });
    expect(first[0]?.items).toHaveLength(5);
    const all = shown(ws, "trip", { whole: new Set(["Projects"]) });
    expect(all["Projects"]).toHaveLength(7);
  });
});

describe("scopeOf", () => {
  it("takes the sign off", () => {
    expect(scopeOf(" # gar ")).toMatchObject({
      scope: { title: "Projects" },
      text: "gar",
    });
    expect(scopeOf("a # b")).toStrictEqual({ scope: null, text: "a # b" });
  });
});

describe("markedParts", () => {
  it("marks each word where one starts, or else where it is", () => {
    expect(markedParts("Unpaint, then paint it", "paint THEN")).toStrictEqual([
      { text: "Unpaint, ", found: false },
      { text: "then", found: true },
      { text: " ", found: false },
      { text: "paint", found: true },
      { text: " it", found: false },
    ]);
    expect(markedParts("Garden", "#den")).toStrictEqual([
      { text: "Gar", found: false },
      { text: "den", found: true },
    ]);
    expect(markedParts("Plain", "")).toStrictEqual([
      { text: "Plain", found: false },
    ]);
  });
});
