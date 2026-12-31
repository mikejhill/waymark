/** @file Tests for the sidebar's foldable parts and for filters kept under a name. */

import { describe, expect, it } from "vitest";

import {
  FilterActions,
  TaskActions,
  TaskLineActions,
  CompletedTasks,
  FieldTips,
  SidebarParts,
  SidebarActions,
  ViewResolver,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

describe("foldPart", () => {
  it("folds only the library until someone chooses", () => {
    expect([...new SidebarParts(new Workspace().state).folded()]).toStrictEqual(
      ["library"],
    );
  });

  it("folds parts and shows them again, and remembers none being folded", () => {
    const ws = new Workspace();
    ws.run(new SidebarActions(ws.context()).fold("labels", true));
    expect(new SidebarParts(ws.state).folded()).toStrictEqual(
      new Set(["library", "labels"]),
    );
    ws.run(new SidebarActions(ws.context()).fold("library", false));
    ws.run(new SidebarActions(ws.context()).fold("labels", false));
    expect(new SidebarParts(ws.state).folded().has("library")).toBe(false);
    expect(new SidebarParts(ws.state).folded().has("labels")).toBe(false);
  });

  it("has nothing to do for a part that is already that way", () => {
    expect(
      new SidebarActions(new Workspace().context()).fold("projects", false),
    ).toStrictEqual([]);
  });
});

describe("shownParts", () => {
  it("shows projects, and filters once there is one", () => {
    const ws = new Workspace();
    expect([...new SidebarParts(ws.state).shown()]).toStrictEqual(["projects"]);
    const added = new FilterActions(ws.context()).add("Soon", "next 7 days");
    ws.run(added.ok ? added.commands : []);
    expect([...new SidebarParts(ws.state).shown()]).toStrictEqual([
      "projects",
      "filters",
    ]);
  });

  it("shows what was chosen, unfolded, even when that is nothing", () => {
    const ws = new Workspace();
    ws.run(new SidebarActions(ws.context()).show("library", true));
    // Filters were not turned down, so they come with the first one.
    expect(new SidebarParts(ws.state).shown()).toStrictEqual(
      new Set(["projects", "filters", "library"]),
    );
    expect(new SidebarParts(ws.state).folded().has("library")).toBe(false);
    ws.run(new SidebarActions(ws.context()).show("library", false));
    ws.run(new SidebarActions(ws.context()).show("projects", false));
    ws.run(new SidebarActions(ws.context()).show("filters", false));
    expect(new SidebarParts(ws.state).shown()).toStrictEqual(new Set());
  });
});

describe("filters", () => {
  it("keeps a query under a name, and changes what it finds", () => {
    const ws = new Workspace();
    const added = new FilterActions(ws.context()).add(" Soon ", "next 7 days ");
    expect(added.ok).toBe(true);
    ws.run(added.ok ? added.commands : []);
    const [filter] = [...ws.state.view.values()];
    expect(filter).toMatchObject({ name: "Soon", query: "next 7 days" });
    const id = filter?.id ?? "";
    const changed = new FilterActions(ws.context()).change(
      id,
      "today | overdue",
    );
    ws.run(changed.ok ? changed.commands : []);
    expect(FilterActions.ownFilter(ws.context(), id)?.query).toBe(
      "today | overdue",
    );
  });

  it.each([
    ["", "today", /name/],
    ["x".repeat(61), "today", /60 characters/],
    ["Soon", " ", /what to find/],
    ["Soon", "today & (", /./],
    ["Soon", `search: ${"x".repeat(1017)}`, /1024 characters/],
  ])("says what is wrong with %j and %j", (name, query, problem) => {
    const result = new FilterActions(new Workspace().context()).add(
      name,
      query,
    );
    expect(result.ok ? "" : result.error).toMatch(problem);
  });

  it("points at the part of a query that is wrong", () => {
    const context = new Workspace().context();
    expect(
      new FilterActions(context).queryProblem("today & milk"),
    ).toMatchObject({
      start: 8,
      end: 12,
    });
    expect(
      new FilterActions(context).queryProblem(`${" ".repeat(1020)}today`),
    ).toBeNull();
    const long = `  search: ${"x".repeat(1017)}`;
    expect(new FilterActions(context).queryProblem(long)).toMatchObject({
      start: 1026,
      end: long.length,
    });
    const face = `search: ${"x".repeat(1015)}😀 `;
    expect(new FilterActions(context).queryProblem(face)).toMatchObject({
      start: 1023,
      end: 1025,
    });
  });

  it("shows a query of several lines as one, with the same places", () => {
    const ws = new Workspace();
    const query = "today\n& milk";
    const view = new ViewResolver(ws.state).resolve(
      { kind: "query", query },
      ws.now,
    );
    expect(view.query).toBe("today & milk");
    expect(view.error).toMatchObject({ start: 8, end: 12 });
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Red fox"),
        Workspaces.noDefaults,
      ),
    );
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Red fox")));
    const added = new FilterActions(ws.context()).add(
      "Foxes",
      'search: "red\nfox"',
    );
    ws.run(added.ok ? added.commands : []);
    const id = [...ws.state.view.keys()][0] ?? "";
    const found = new CompletedTasks(ws.state).of(
      { kind: "saved", id },
      ws.now,
    );
    expect(found.map(({ title }) => title)).toStrictEqual(["Red fox"]);
  });

  it("has none to change for an id that is not there", () => {
    expect(
      FilterActions.ownFilter(new Workspace().context(), "nothing"),
    ).toBeNull();
  });
});

describe("fieldTip", () => {
  it("says what a field is for, and the key that goes to it", () => {
    expect(FieldTips.of("deadline")).toMatch(
      /has to be done by.*Key: Shift D$/,
    );
    expect(FieldTips.of("description")).not.toContain("Key");
  });
});
