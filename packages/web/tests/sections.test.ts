/** @file Tests for putting sections in order. */

import { describe, expect, it } from "vitest";

import {
  ProjectActions,
  inOrder,
  moveSection,
  placeSection,
} from "../src/workspace/index.ts";
import { Workspace } from "./workspace-fixtures.ts";

/** A project with three sections, and one section elsewhere. */
function seeded(): Workspace {
  const ws = new Workspace();
  ws.run(new ProjectActions(ws.context()).add("Trip", null));
  ws.run(new ProjectActions(ws.context()).add("Home", null));
  for (const name of ["Before", "During", "After"]) {
    ws.run(
      new ProjectActions(ws.context()).addSection(ws.projectId("Trip"), name),
    );
  }
  ws.run(
    new ProjectActions(ws.context()).addSection(ws.projectId("Home"), "Attic"),
  );
  return ws;
}

/** The id of a section by its name. */
function idOf(ws: Workspace, name: string): string {
  return (
    [...ws.state.section.values()].find((section) => section.name === name)
      ?.id ?? ""
  );
}

/** The names of the sections of the trip, in order. */
function names(ws: Workspace): string[] {
  const projectId = ws.projectId("Trip");
  return inOrder(ws.state.section.values())
    .filter((section) => section.projectId === projectId)
    .map((section) => section.name);
}

describe("ordering sections", () => {
  it("puts a section before or after another", () => {
    const ws = seeded();
    const [before, during, after] = [
      idOf(ws, "Before"),
      idOf(ws, "During"),
      idOf(ws, "After"),
    ];
    ws.run(placeSection(ws.context(), after, before, false));
    expect(names(ws)).toStrictEqual(["After", "Before", "During"]);
    ws.run(placeSection(ws.context(), after, during, true));
    expect(names(ws)).toStrictEqual(["Before", "During", "After"]);
  });

  it("does nothing where it stands already, on itself, or in another project", () => {
    const ws = seeded();
    const during = idOf(ws, "During");
    for (const [other, after] of [
      ["Before", true],
      ["After", false],
      ["During", true],
      ["Attic", true],
    ] as const) {
      expect(
        placeSection(ws.context(), during, idOf(ws, other), after),
      ).toStrictEqual([]);
    }
  });

  it("moves a section by one, and not past the ends", () => {
    const ws = seeded();
    ws.run(moveSection(ws.context(), idOf(ws, "Before"), 1));
    expect(names(ws)).toStrictEqual(["During", "Before", "After"]);
    ws.run(moveSection(ws.context(), idOf(ws, "After"), -1));
    expect(names(ws)).toStrictEqual(["During", "After", "Before"]);
    expect(moveSection(ws.context(), idOf(ws, "During"), -1)).toStrictEqual([]);
    expect(moveSection(ws.context(), idOf(ws, "Before"), 1)).toStrictEqual([]);
  });
});
