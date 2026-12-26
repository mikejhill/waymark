/** @file Tests for putting sections in order. */

import { describe, expect, it } from "vitest";

import {
  ProjectActions,
  Ordering,
  SectionActions,
} from "../src/workspace/index.ts";
import { Workspace } from "./workspace-fixtures.ts";

/** Fills a project with sections, and reads them. */
class Trip {
  /** A project with three sections, and one section elsewhere. */
  static seeded(): Workspace {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Trip", null));
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    for (const name of ["Before", "During", "After"]) {
      ws.run(
        new ProjectActions(ws.context()).addSection(ws.projectId("Trip"), name),
      );
    }
    ws.run(
      new ProjectActions(ws.context()).addSection(
        ws.projectId("Home"),
        "Attic",
      ),
    );
    return ws;
  }

  /** The id of a section by its name. */
  static idOf(ws: Workspace, name: string): string {
    return (
      [...ws.state.section.values()].find((section) => section.name === name)
        ?.id ?? ""
    );
  }

  /** The names of the sections of the trip, in order. */
  static names(ws: Workspace): string[] {
    const projectId = ws.projectId("Trip");
    return Ordering.inOrder(ws.state.section.values())
      .filter((section) => section.projectId === projectId)
      .map((section) => section.name);
  }
}

describe("ordering sections", () => {
  it("puts a section before or after another", () => {
    const ws = Trip.seeded();
    const [before, during, after] = [
      Trip.idOf(ws, "Before"),
      Trip.idOf(ws, "During"),
      Trip.idOf(ws, "After"),
    ];
    ws.run(new SectionActions(ws.context()).place(after, before, false));
    expect(Trip.names(ws)).toStrictEqual(["After", "Before", "During"]);
    ws.run(new SectionActions(ws.context()).place(after, during, true));
    expect(Trip.names(ws)).toStrictEqual(["Before", "During", "After"]);
  });

  it("does nothing where it stands already, on itself, or in another project", () => {
    const ws = Trip.seeded();
    const during = Trip.idOf(ws, "During");
    for (const [other, after] of [
      ["Before", true],
      ["After", false],
      ["During", true],
      ["Attic", true],
    ] as const) {
      expect(
        new SectionActions(ws.context()).place(
          during,
          Trip.idOf(ws, other),
          after,
        ),
      ).toStrictEqual([]);
    }
  });

  it("moves a section by one, and not past the ends", () => {
    const ws = Trip.seeded();
    ws.run(new SectionActions(ws.context()).move(Trip.idOf(ws, "Before"), 1));
    expect(Trip.names(ws)).toStrictEqual(["During", "Before", "After"]);
    ws.run(new SectionActions(ws.context()).move(Trip.idOf(ws, "After"), -1));
    expect(Trip.names(ws)).toStrictEqual(["During", "After", "Before"]);
    expect(
      new SectionActions(ws.context()).move(Trip.idOf(ws, "During"), -1),
    ).toStrictEqual([]);
    expect(
      new SectionActions(ws.context()).move(Trip.idOf(ws, "Before"), 1),
    ).toStrictEqual([]);
  });
});
