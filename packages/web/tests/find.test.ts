/** @file Tests for what a search finds, and in which order. */

import { describe, expect, it } from "vitest";

import {
  LabelNames,
  ProjectActions,
  TaskLineActions,
  EntityActions,
  Finder,
  Routes,
  FindText,
  Findables,
  type FindRequest,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Fills a workspace, and searches it. */
class Search {
  /** A workspace with a few of everything. */
  static filled(): Workspace {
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
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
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
  static shown(
    ws: Workspace,
    typed: string,
    more: Partial<FindRequest> = {},
  ): Record<string, string[]> {
    const groups = new Finder({
      state: ws.state,
      typed,
      recent: [],
      whole: new Set(),
      ...more,
    }).find();
    return Object.fromEntries(
      groups.map(({ title, items }) => [
        title,
        items.map((each) => each.title),
      ]),
    );
  }
}

describe("find", () => {
  it("begins with what was open lately, pages, favorites, and commands", () => {
    const ws = Search.filled();
    ws.run(
      new EntityActions(ws.context()).toggleFavorite(
        "project",
        ws.projectId("House"),
      ),
    );
    const rent = ws.task("Pay rent");
    const recent = [
      Routes.hashOf({ kind: "builtin", id: "today" }),
      Findables.taskKey(rent.id),
      "#/project/gone",
      Routes.hashOf({ kind: "project", id: ws.projectId("Garden") }),
    ];
    const groups = Search.shown(ws, "", { recent });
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
    const groups = new Finder({
      state: Search.filled().state,
      typed: "",
      recent: [],
      whole: new Set(),
    }).find();
    const keys = groups.flatMap(({ items }) =>
      items.map((each) => [each.title, each.keys]),
    );
    expect(keys).toContainEqual(["Inbox", "G then I"]);
    expect(keys).toContainEqual(["Add a Task", "Q"]);
    expect(keys).toContainEqual(["Keyboard Shortcuts", "?"]);
  });

  it("puts the heading with the closest fit first, and tasks among equals", () => {
    const ws = Search.filled();
    expect(Object.keys(Search.shown(ws, "garden"))).toStrictEqual([
      "Projects",
      "Tasks",
      "Labels",
      "Filters",
    ]);
    expect(Search.shown(ws, "garden")["Tasks"]).toStrictEqual([
      "Garden chairs",
      "Rake the garden",
    ]);
    expect(Object.keys(Search.shown(ws, "gard"))[0]).toBe("Tasks");
  });

  it("puts what was open lately first among equals", () => {
    const ws = Search.filled();
    ws.run(new ProjectActions(ws.context()).add("Garage", null));
    const recent = [
      Routes.hashOf({ kind: "project", id: ws.projectId("Garage") }),
    ];
    expect(Search.shown(ws, "gar")["Projects"]).toStrictEqual([
      "Garden",
      "Garage",
    ]);
    expect(Search.shown(ws, "gar", { recent })["Projects"]).toStrictEqual([
      "Garage",
      "Garden",
    ]);
  });

  it("finds a setting by where it is", () => {
    const groups = Search.shown(Search.filled(), "settings data");
    expect(Object.entries(groups)).toStrictEqual([["Settings", ["Your Data"]]]);
  });

  it("finds a phrase in quotes", () => {
    const groups = Search.shown(Search.filled(), '"rake the"');
    expect(Object.entries(groups)).toStrictEqual([
      ["Tasks", ["Rake the garden"]],
    ]);
  });

  it("keeps to one kind after its sign, and lists all of it", () => {
    const ws = Search.filled();
    expect(Object.entries(Search.shown(ws, "#"))).toStrictEqual([
      ["Projects", ["Garden", "House", "Old Shed"]],
    ]);
    expect(Object.entries(Search.shown(ws, "@ga"))).toStrictEqual([
      ["Labels", ["garden-tools"]],
    ]);
    expect(Search.shown(ws, "> new")["Commands"]).toStrictEqual([
      "New Project",
      "New Filter",
      "New Label",
      "New Team",
    ]);
    expect(Search.shown(ws, "#nothing")).toStrictEqual({});
  });

  it("shows the first of many, and all when asked", () => {
    const ws = new Workspace();
    for (const number of [1, 2, 3, 4, 5, 6, 7]) {
      ws.run(
        new ProjectActions(ws.context()).add(`Trip ${String(number)}`, null),
      );
    }
    const first = new Finder({
      state: ws.state,
      typed: "trip",
      recent: [],
      whole: new Set(),
    }).find();
    expect(first[0]).toMatchObject({ title: "Projects", total: 7 });
    expect(first[0]?.items).toHaveLength(5);
    const all = Search.shown(ws, "trip", { whole: new Set(["Projects"]) });
    expect(all["Projects"]).toHaveLength(7);
  });
});

describe("scopeOf", () => {
  it("takes the sign off", () => {
    expect(FindText.scopeOf(" # gar ")).toMatchObject({
      scope: { title: "Projects" },
      text: "gar",
    });
    expect(FindText.scopeOf("a # b")).toStrictEqual({
      scope: null,
      text: "a # b",
    });
  });
});

describe("markedParts", () => {
  it("marks each word where one starts, or else where it is", () => {
    expect(
      FindText.markedParts("Unpaint, then paint it", "paint THEN"),
    ).toStrictEqual([
      { text: "Unpaint, ", found: false },
      { text: "then", found: true },
      { text: " ", found: false },
      { text: "paint", found: true },
      { text: " it", found: false },
    ]);
    expect(FindText.markedParts("Garden", "#den")).toStrictEqual([
      { text: "Gar", found: false },
      { text: "den", found: true },
    ]);
    expect(FindText.markedParts("Plain", "")).toStrictEqual([
      { text: "Plain", found: false },
    ]);
  });
});
