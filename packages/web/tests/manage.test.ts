/** @file Tests for the Manage page: what it lists, and changing several places at once. */

import assert from "node:assert/strict";

import { describe, expect, it } from "vitest";

import {
  FilterActions,
  ProjectActions,
  TaskLineActions,
  TeamActions,
  PlaceActions,
  Routes,
  ManagedPlaces,
  type ManagedPlace,
  type PlaceChange,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Fills a workspace, and changes its places. */
class Managed {
  /** What a part of the page lists, whatever the headings. */
  static listed(ws: Workspace, part: string, text = ""): ManagedPlace[] {
    return new ManagedPlaces(ws.state)
      .in(part, text)
      .flatMap(({ places }) => [...places]);
  }

  /** The names in a part of the page. */
  static names(ws: Workspace, part: string, text = ""): string[] {
    return Managed.listed(ws, part, text).map(({ title }) => title);
  }

  /** Change places, and fail when nothing can be changed. */
  static change(
    ws: Workspace,
    places: readonly ManagedPlace[],
    what: PlaceChange,
  ): string {
    const result = new PlaceActions(ws.context()).change(places, what);
    assert.ok(result.ok);
    ws.run(result.commands);
    return result.label;
  }

  /** A workspace with two projects, one inside the other, and a task with two labels. */
  static shed(): Workspace {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Shed", null));
    ws.run(new ProjectActions(ws.context()).add("Bench", ws.projectId("Shed")));
    const line = ws.draft("Sharpen the plane @steel @wood");
    ws.run(new TaskLineActions(ws.context()).add(line, Workspaces.noDefaults));
    return ws;
  }
}

describe("managedIn", () => {
  it("lists one kind of place at a time, with archived projects apart", () => {
    const ws = Managed.shed();
    expect(Managed.names(ws, "projects")).toStrictEqual(["Shed", "Bench"]);
    expect(Managed.names(ws, "labels")).toStrictEqual(["@steel", "@wood"]);
    expect(Managed.names(ws, "labels", " WOO")).toStrictEqual(["@wood"]);
    Managed.change(ws, Managed.listed(ws, "projects", "Bench"), "archive");
    expect(
      new ManagedPlaces(ws.state)
        .in("projects")
        .map(({ title, places }) => [title, places.length]),
    ).toStrictEqual([
      [null, 1],
      ["Archived Projects", 1],
    ]);
  });

  it("has a list for each team", () => {
    const ws = Managed.shed();
    ws.run(new TeamActions(ws.context()).addTeam("Crew"));
    const [team] = [...ws.state.team.values()];
    const part = ManagedPlaces.teamPart(team?.id ?? "");
    ws.run(new ProjectActions(ws.context()).add("Trail", null, team?.id ?? ""));
    expect(new ManagedPlaces(ws.state).parts()).toContainEqual([part, "Crew"]);
    expect(Managed.names(ws, part)).toStrictEqual(["Trail"]);
    expect(Managed.names(ws, "projects")).not.toContain("Trail");
    Managed.change(ws, Managed.listed(ws, part), "archive");
    expect(Managed.names(ws, part)).toStrictEqual(["Trail"]);
    expect(Managed.names(ws, "projects")).not.toContain("Trail");
  });
});

describe("changePlaces", () => {
  it("takes two labels off a task that has both", () => {
    const ws = Managed.shed();
    expect(Managed.change(ws, Managed.listed(ws, "labels"), "delete")).toBe(
      "Deleted 2 labels",
    );
    expect(ws.task("Sharpen the plane").labels).toStrictEqual([]);
  });

  it("deletes a project along with one inside it", () => {
    const ws = Managed.shed();
    Managed.change(ws, Managed.listed(ws, "projects"), "delete");
    expect(Managed.names(ws, "projects")).toStrictEqual([]);
  });

  it("says what goes along with a project", () => {
    const ws = Managed.shed();
    expect(
      Managed.change(ws, Managed.listed(ws, "projects", "Shed"), "delete"),
    ).toBe("Deleted Shed, with 1 project inside");
    expect(Managed.names(ws, "projects")).toStrictEqual([]);
  });

  it("changes only what is not that way already", () => {
    const ws = Managed.shed();
    Managed.change(ws, Managed.listed(ws, "projects", "Shed"), "favorite");
    const both = Managed.listed(ws, "projects");
    expect(PlaceActions.changesFor(both)).toStrictEqual([
      "favorite",
      "archive",
      "delete",
    ]);
    expect(Managed.change(ws, both, "favorite")).toBe(
      "Added to favorites: Bench",
    );
    expect(PlaceActions.changesFor(Managed.listed(ws, "projects"))[0]).toBe(
      "unfavorite",
    );
    expect(new PlaceActions(ws.context()).change(both, "unarchive").ok).toBe(
      false,
    );
  });

  it("offers archiving for projects alone, and nothing for nothing", () => {
    const ws = Managed.shed();
    expect(PlaceActions.changesFor(Managed.listed(ws, "labels"))).toStrictEqual(
      ["favorite", "delete"],
    );
    expect(PlaceActions.changesFor([])).toStrictEqual([]);
  });
});

describe("placeRenamed", () => {
  it("renames a filter, and a label along with its tasks", () => {
    const ws = Managed.shed();
    const added = new FilterActions(ws.context()).add("Soon", "today");
    ws.run(added.ok ? added.commands : []);
    for (const [part, text, name] of [
      ["filters", "Soon", "Now"],
      ["labels", "steel", "@iron"],
    ] as const) {
      const [place] = Managed.listed(ws, part, text);
      assert.ok(place !== undefined);
      const result = new PlaceActions(ws.context()).rename(place, name);
      assert.ok(result.ok);
      ws.run(result.commands);
    }
    expect(Managed.names(ws, "filters")).toStrictEqual(["Now"]);
    expect(ws.task("Sharpen the plane").labels).toStrictEqual(["iron", "wood"]);
  });

  it("says why a label cannot have a name", () => {
    const ws = Managed.shed();
    const [steel] = Managed.listed(ws, "labels");
    assert.ok(steel !== undefined);
    const tried = (name: string): unknown =>
      new PlaceActions(ws.context()).rename(steel, name);
    expect(tried("two words")).toMatchObject({ ok: false });
    expect(tried("Wood")).toMatchObject({ ok: false });
  });
});

describe("the address of the page", () => {
  it.each(["#/manage", "#/manage/labels", "#/manage/team/x/new"])(
    "goes there and back: %s",
    (hash) => {
      expect(Routes.hashOf(Routes.viewOf(hash))).toBe(hash);
    },
  );

  it("is still found by its old name", () => {
    expect(Routes.viewOf("#/browse")).toStrictEqual({ kind: "manage" });
  });
});
