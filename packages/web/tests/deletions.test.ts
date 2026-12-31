/** @file Tests for what is said before a place is deleted. */

import { describe, expect, it } from "vitest";

import {
  Deletions,
  EntityActions,
  ManagedPlaces,
  PlaceActions,
  ProjectActions,
  TaskLineActions,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** A project inside another, each with a task, one of them labeled. */
class Yard {
  readonly ws = new Workspace();

  constructor() {
    const { ws } = this;
    ws.run(new ProjectActions(ws.context()).add("Yard", null));
    ws.run(new ProjectActions(ws.context()).add("Pond", ws.projectId("Yard")));
    for (const text of ["Rake #Yard", "Fill #Pond @wet", "Skim #Pond @wet"]) {
      const line = ws.draft(text);
      ws.run(
        new TaskLineActions(ws.context()).add(line, Workspaces.noDefaults),
      );
    }
  }

  /** What is said before some places of a part of the Manage page are deleted. */
  said(part: string, names: readonly string[]): string | null {
    const { ws } = this;
    const places = new ManagedPlaces(ws.state)
      .in(part, "")
      .flatMap((group) => [...group.places])
      .filter(({ title }) => names.includes(title));
    const result = new PlaceActions(ws.context()).change(places, "delete");
    return new Deletions(ws.state).effectOf(
      result.ok ? result.commands : [],
      places.filter(({ kind }) => kind === "project").length,
    );
  }
}

describe("Deletions", () => {
  it.each([
    [["Pond"], "This also deletes 2 tasks."],
    [["Yard"], "This also deletes 1 project and 3 tasks."],
    [["Yard", "Pond"], "This also deletes 3 tasks."],
  ])("counts what is inside %j", (names, said) => {
    expect(new Yard().said("projects", names)).toBe(said);
  });

  it("says which tasks lose a label", () => {
    expect(new Yard().said("labels", ["@wet"])).toBe(
      "This also changes 2 tasks.",
    );
  });

  it("says nothing about an empty place", () => {
    const { ws } = new Yard();
    ws.run(new ProjectActions(ws.context()).add("Shed", null));
    const trash = new EntityActions(ws.context()).trash(
      "project",
      ws.projectId("Shed"),
    );
    expect(new Deletions(ws.state).effectOf(trash, 1)).toBeNull();
  });
});
