/** @file Tests for the Manage page: what it lists, and changing several places at once. */

import { describe, expect, it } from "vitest";

import {
  addFilter,
  ProjectActions,
  TaskLineActions,
  addTeam,
  changePlaces,
  changesFor,
  hashOf,
  managedIn,
  manageParts,
  placeRenamed,
  teamPart,
  viewOf,
  type ManagedPlace,
  type PlaceChange,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

/** What a part of the page lists, whatever the headings. */
function listed(ws: Workspace, part: string, text = ""): ManagedPlace[] {
  return managedIn(ws.state, part, text).flatMap(({ places }) => [...places]);
}

/** The names in a part of the page. */
function names(ws: Workspace, part: string, text = ""): string[] {
  return listed(ws, part, text).map(({ title }) => title);
}

/** Change places, and fail when nothing can be changed. */
function change(
  ws: Workspace,
  places: readonly ManagedPlace[],
  what: PlaceChange,
): string {
  const result = changePlaces(ws.context(), places, what);
  expect(result.ok).toBe(true);
  ws.run(result.ok ? result.commands : []);
  return result.ok ? result.label : "";
}

/** A workspace with two projects, one inside the other, and a task with two labels. */
function shed(): Workspace {
  const ws = new Workspace();
  ws.run(new ProjectActions(ws.context()).add("Shed", null));
  ws.run(new ProjectActions(ws.context()).add("Bench", ws.projectId("Shed")));
  const line = ws.draft("Sharpen the plane @steel @wood");
  ws.run(new TaskLineActions(ws.context()).add(line, NO_DEFAULTS));
  return ws;
}

describe("managedIn", () => {
  it("lists one kind of place at a time, with archived projects apart", () => {
    const ws = shed();
    expect(names(ws, "projects")).toStrictEqual(["Shed", "Bench"]);
    expect(names(ws, "labels")).toStrictEqual(["@steel", "@wood"]);
    expect(names(ws, "labels", " WOO")).toStrictEqual(["@wood"]);
    change(ws, listed(ws, "projects", "Bench"), "archive");
    expect(
      managedIn(ws.state, "projects").map(({ title, places }) => [
        title,
        places.length,
      ]),
    ).toStrictEqual([
      [null, 1],
      ["Archived Projects", 1],
    ]);
  });

  it("has a list for each team", () => {
    const ws = shed();
    ws.run(addTeam(ws.context(), "Crew"));
    const [team] = [...ws.state.team.values()];
    const part = teamPart(team?.id ?? "");
    ws.run(new ProjectActions(ws.context()).add("Trail", null, team?.id ?? ""));
    expect(manageParts(ws.state)).toContainEqual([part, "Crew"]);
    expect(names(ws, part)).toStrictEqual(["Trail"]);
    expect(names(ws, "projects")).not.toContain("Trail");
    change(ws, listed(ws, part), "archive");
    expect(names(ws, part)).toStrictEqual(["Trail"]);
    expect(names(ws, "projects")).not.toContain("Trail");
  });
});

describe("changePlaces", () => {
  it("takes two labels off a task that has both", () => {
    const ws = shed();
    expect(change(ws, listed(ws, "labels"), "delete")).toBe("Deleted 2 labels");
    expect(ws.task("Sharpen the plane").labels).toStrictEqual([]);
  });

  it("deletes a project along with one inside it", () => {
    const ws = shed();
    change(ws, listed(ws, "projects"), "delete");
    expect(names(ws, "projects")).toStrictEqual([]);
  });

  it("says what goes along with a project", () => {
    const ws = shed();
    expect(change(ws, listed(ws, "projects", "Shed"), "delete")).toBe(
      "Deleted Shed, with 1 project inside",
    );
    expect(names(ws, "projects")).toStrictEqual([]);
  });

  it("changes only what is not that way already", () => {
    const ws = shed();
    change(ws, listed(ws, "projects", "Shed"), "favorite");
    const both = listed(ws, "projects");
    expect(changesFor(both)).toStrictEqual(["favorite", "archive", "delete"]);
    expect(change(ws, both, "favorite")).toBe("Added to favorites: Bench");
    expect(changesFor(listed(ws, "projects"))[0]).toBe("unfavorite");
    expect(changePlaces(ws.context(), both, "unarchive").ok).toBe(false);
  });

  it("offers archiving for projects alone, and nothing for nothing", () => {
    const ws = shed();
    expect(changesFor(listed(ws, "labels"))).toStrictEqual([
      "favorite",
      "delete",
    ]);
    expect(changesFor([])).toStrictEqual([]);
  });
});

describe("placeRenamed", () => {
  it("renames a filter, and a label along with its tasks", () => {
    const ws = shed();
    const added = addFilter(ws.context(), "Soon", "today");
    ws.run(added.ok ? added.commands : []);
    for (const [part, text, name] of [
      ["filters", "Soon", "Now"],
      ["labels", "steel", "@iron"],
    ] as const) {
      const [place] = listed(ws, part, text);
      const result = place && placeRenamed(ws.context(), place, name);
      ws.run(result?.ok === true ? result.commands : []);
    }
    expect(names(ws, "filters")).toStrictEqual(["Now"]);
    expect(ws.task("Sharpen the plane").labels).toStrictEqual(["iron", "wood"]);
  });

  it("says why a label cannot have a name", () => {
    const ws = shed();
    const [steel] = listed(ws, "labels");
    const tried = (name: string): unknown =>
      steel && placeRenamed(ws.context(), steel, name);
    expect(tried("two words")).toMatchObject({ ok: false });
    expect(tried("Wood")).toMatchObject({ ok: false });
  });
});

describe("the address of the page", () => {
  it.each(["#/manage", "#/manage/labels", "#/manage/team/x/new"])(
    "goes there and back: %s",
    (hash) => {
      expect(hashOf(viewOf(hash))).toBe(hash);
    },
  );

  it("is still found by its old name", () => {
    expect(viewOf("#/browse")).toStrictEqual({ kind: "manage" });
  });
});
