/** @file Tests for the sidebar's foldable parts and for filters kept under a name. */

import { describe, expect, it } from "vitest";

import {
  addFilter,
  TaskActions,
  TaskLineActions,
  changeFilter,
  completedFor,
  fieldTip,
  foldedParts,
  foldPart,
  ownFilter,
  queryProblem,
  resolveView,
  showPart,
  shownParts,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

describe("foldPart", () => {
  it("folds only the library until someone chooses", () => {
    expect([...foldedParts(new Workspace().state)]).toStrictEqual(["library"]);
  });

  it("folds parts and shows them again, and remembers none being folded", () => {
    const ws = new Workspace();
    ws.run(foldPart(ws.context(), "labels", true));
    expect(foldedParts(ws.state)).toStrictEqual(new Set(["library", "labels"]));
    ws.run(foldPart(ws.context(), "library", false));
    ws.run(foldPart(ws.context(), "labels", false));
    expect(foldedParts(ws.state).has("library")).toBe(false);
    expect(foldedParts(ws.state).has("labels")).toBe(false);
  });

  it("has nothing to do for a part that is already that way", () => {
    expect(
      foldPart(new Workspace().context(), "projects", false),
    ).toStrictEqual([]);
  });
});

describe("shownParts", () => {
  it("shows projects, and filters once there is one", () => {
    const ws = new Workspace();
    expect([...shownParts(ws.state)]).toStrictEqual(["projects"]);
    const added = addFilter(ws.context(), "Soon", "next 7 days");
    ws.run(added.ok ? added.commands : []);
    expect([...shownParts(ws.state)]).toStrictEqual(["projects", "filters"]);
  });

  it("shows what was chosen, unfolded, even when that is nothing", () => {
    const ws = new Workspace();
    ws.run(showPart(ws.context(), "library", true));
    // Filters were not turned down, so they come with the first one.
    expect(shownParts(ws.state)).toStrictEqual(
      new Set(["projects", "filters", "library"]),
    );
    expect(foldedParts(ws.state).has("library")).toBe(false);
    ws.run(showPart(ws.context(), "library", false));
    ws.run(showPart(ws.context(), "projects", false));
    ws.run(showPart(ws.context(), "filters", false));
    expect(shownParts(ws.state)).toStrictEqual(new Set());
  });
});

describe("filters", () => {
  it("keeps a query under a name, and changes what it finds", () => {
    const ws = new Workspace();
    const added = addFilter(ws.context(), " Soon ", "next 7 days ");
    expect(added.ok).toBe(true);
    ws.run(added.ok ? added.commands : []);
    const [filter] = [...ws.state.view.values()];
    expect(filter).toMatchObject({ name: "Soon", query: "next 7 days" });
    const id = filter?.id ?? "";
    const changed = changeFilter(ws.context(), id, "today | overdue");
    ws.run(changed.ok ? changed.commands : []);
    expect(ownFilter(ws.context(), id)?.query).toBe("today | overdue");
  });

  it.each([
    ["", "today", /name/],
    ["x".repeat(61), "today", /60 characters/],
    ["Soon", " ", /what to find/],
    ["Soon", "today & (", /./],
    ["Soon", `search: ${"x".repeat(1017)}`, /1024 characters/],
  ])("says what is wrong with %j and %j", (name, query, problem) => {
    const result = addFilter(new Workspace().context(), name, query);
    expect(result.ok ? "" : result.error).toMatch(problem);
  });

  it("points at the part of a query that is wrong", () => {
    const context = new Workspace().context();
    expect(queryProblem(context, "today & milk")).toMatchObject({
      start: 8,
      end: 12,
    });
    expect(queryProblem(context, `${" ".repeat(1020)}today`)).toBeNull();
    const long = `  search: ${"x".repeat(1017)}`;
    expect(queryProblem(context, long)).toMatchObject({
      start: 1026,
      end: long.length,
    });
    const face = `search: ${"x".repeat(1015)}😀 `;
    expect(queryProblem(context, face)).toMatchObject({
      start: 1023,
      end: 1025,
    });
  });

  it("shows a query of several lines as one, with the same places", () => {
    const ws = new Workspace();
    const query = "today\n& milk";
    const view = resolveView(ws.state, { kind: "query", query }, ws.now);
    expect(view.query).toBe("today & milk");
    expect(view.error).toMatchObject({ start: 8, end: 12 });
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Red fox"), NO_DEFAULTS),
    );
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Red fox")));
    const added = addFilter(ws.context(), "Foxes", 'search: "red\nfox"');
    ws.run(added.ok ? added.commands : []);
    const id = [...ws.state.view.keys()][0] ?? "";
    const found = completedFor(ws.state, { kind: "saved", id }, ws.now);
    expect(found.map(({ title }) => title)).toStrictEqual(["Red fox"]);
  });

  it("has none to change for an id that is not there", () => {
    expect(ownFilter(new Workspace().context(), "nothing")).toBeNull();
  });
});

describe("fieldTip", () => {
  it("says what a field is for, and the key that goes to it", () => {
    expect(fieldTip("deadline")).toMatch(/last day.*Key: Shift D$/);
    expect(fieldTip("description")).not.toContain("Key");
  });
});
