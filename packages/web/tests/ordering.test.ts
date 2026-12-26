/** @file Tests for arranging projects, labels, and filters by hand. */

import assert from "node:assert/strict";

import type { Project } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  LabelNames,
  ProjectActions,
  TeamActions,
  Ordering,
  OrderActions,
  Teams,
} from "../src/workspace/index.ts";
import { Workspace } from "./workspace-fixtures.ts";

/** Fills a workspace with projects, and moves them. */
class Shelf {
  /** A workspace with projects at the top, and one under the first. */
  static shelf(): Workspace {
    const ws = new Workspace();
    for (const name of ["Ash", "Birch", "Cedar"]) {
      ws.run(new ProjectActions(ws.context()).add(name, null));
    }
    ws.run(new ProjectActions(ws.context()).add("Acorn", ws.projectId("Ash")));
    return ws;
  }

  /** The projects as the sidebar lists them, those under another set in. */
  static listed(ws: Workspace): string[] {
    return new Ordering(ws.state)
      .projectTree()
      .map(({ project, depth }) => `${"-".repeat(depth)}${project.name}`);
  }

  /** Put a project beside another. */
  static move(
    ws: Workspace,
    name: string,
    other: string,
    after: boolean,
  ): void {
    ws.run(
      new OrderActions(ws.context()).placeBeside(
        "project",
        ws.projectId(name),
        ws.projectId(other),
        after,
      ),
    );
  }
}

describe("placeInside", () => {
  const projectOf = (ws: Workspace, name: string): Project => {
    const project = ws.state.project.get(ws.projectId(name));
    if (project === undefined) {
      throw new Error(`There is no project ${name}`);
    }
    return project;
  };

  it("puts a project after those inside another, and back out at the end", () => {
    const ws = Shelf.shelf();
    const ash = ws.projectId("Ash");
    ws.run(
      new OrderActions(ws.context()).placeInside(projectOf(ws, "Birch"), ash),
    );
    expect(Shelf.listed(ws)).toStrictEqual([
      "Ash",
      "-Acorn",
      "-Birch",
      "Cedar",
    ]);
    expect(
      new OrderActions(ws.context()).placeInside(projectOf(ws, "Birch"), ash),
    ).toStrictEqual([]);
    ws.run(
      new OrderActions(ws.context()).placeInside(projectOf(ws, "Acorn"), null),
    );
    expect(Shelf.listed(ws)).toStrictEqual(["Ash", "-Birch", "Cedar", "Acorn"]);
  });

  it("offers no project under itself, and none that would be too deep", () => {
    const ws = Shelf.shelf();
    const around = (name: string): string[] =>
      new Ordering(ws.state)
        .projectsAround(projectOf(ws, name))
        .map(({ project }) => project.name);
    expect(around("Ash")).toStrictEqual(["Birch", "Cedar"]);
    ws.run(new ProjectActions(ws.context()).add("Bud", ws.projectId("Acorn")));
    ws.run(new ProjectActions(ws.context()).add("Cup", ws.projectId("Bud")));
    expect(new Ordering(ws.state).holdsProjects(projectOf(ws, "Bud"))).toBe(
      true,
    );
    expect(new Ordering(ws.state).holdsProjects(projectOf(ws, "Cup"))).toBe(
      false,
    );
    expect(around("Birch")).toStrictEqual(["Ash", "Acorn", "Bud", "Cedar"]);
    expect(around("Ash")).toStrictEqual([]);
  });
});

describe("placeBeside", () => {
  it("puts a project before or after another", () => {
    const ws = Shelf.shelf();
    Shelf.move(ws, "Cedar", "Ash", false);
    expect(Shelf.listed(ws)).toStrictEqual(["Cedar", "Ash", "-Acorn", "Birch"]);
    Shelf.move(ws, "Cedar", "Ash", true);
    expect(Shelf.listed(ws)).toStrictEqual(["Ash", "-Acorn", "Cedar", "Birch"]);
  });

  it("puts a project where the other one hangs", () => {
    const ws = Shelf.shelf();
    Shelf.move(ws, "Birch", "Acorn", false);
    expect(Shelf.listed(ws)).toStrictEqual([
      "Ash",
      "-Birch",
      "-Acorn",
      "Cedar",
    ]);
    Shelf.move(ws, "Acorn", "Ash", false);
    expect(Shelf.listed(ws)).toStrictEqual(["Acorn", "Ash", "-Birch", "Cedar"]);
  });

  it("does nothing under itself, where it already is, or into a team", () => {
    const ws = Shelf.shelf();
    ws.run(new TeamActions(ws.context()).addTeam("Crew"));
    ws.run(
      new ProjectActions(ws.context()).add(
        "Dogwood",
        null,
        new Teams(ws.state).all()[0]?.id,
      ),
    );
    for (const [name, other, after] of [
      ["Ash", "Acorn", true],
      ["Ash", "Birch", false],
      ["Birch", "Ash", true],
      ["Ash", "Ash", false],
      ["Ash", "Dogwood", false],
    ] as const) {
      expect(
        new OrderActions(ws.context()).placeBeside(
          "project",
          ws.projectId(name),
          ws.projectId(other),
          after,
        ),
      ).toStrictEqual([]);
    }
  });

  it("does nothing with a label dropped on itself", () => {
    const ws = new Workspace();
    for (const name of ["one", "two", "three"]) {
      ws.run(new LabelNames(ws.context()).add(name));
    }
    const id = new Ordering(ws.state).ownLabels()[1]?.id ?? "";
    expect(
      new OrderActions(ws.context()).placeBeside("label", id, id, true),
    ).toStrictEqual([]);
    expect(
      new OrderActions(ws.context()).placeBeside("label", id, id, false),
    ).toStrictEqual([]);
  });

  it("does not nest projects deeper than they can go", () => {
    const ws = Shelf.shelf();
    ws.run(new ProjectActions(ws.context()).add("Bud", ws.projectId("Birch")));
    ws.run(new ProjectActions(ws.context()).add("Cup", ws.projectId("Acorn")));
    ws.run(new ProjectActions(ws.context()).add("Dew", ws.projectId("Cup")));
    Shelf.move(ws, "Ash", "Bud", true);
    expect(Shelf.listed(ws)[0]).toBe("Ash");
    Shelf.move(ws, "Acorn", "Bud", true);
    expect(Shelf.listed(ws)).toContain("---Dew");
  });

  it("lists a project whose parent is archived at the top", () => {
    const ws = Shelf.shelf();
    ws.run(
      new ProjectActions(ws.context()).setArchived(ws.projectId("Ash"), true),
    );
    expect(Shelf.listed(ws)).toHaveLength(3);
    Shelf.move(ws, "Cedar", "Acorn", false);
    expect(Shelf.listed(ws).indexOf("Cedar")).toBe(
      Shelf.listed(ws).indexOf("Acorn") - 1,
    );
  });

  it("lists a project under the Inbox at the top", () => {
    const ws = Shelf.shelf();
    ws.run(new ProjectActions(ws.context()).add("Elm", "inbox"));
    expect(Shelf.listed(ws)).toContain("Elm");
  });

  it("tells apart labels that two devices gave one place", () => {
    const ws = new Workspace();
    for (const name of ["one", "two", "three"]) {
      ws.run(new LabelNames(ws.context()).add(name));
    }
    const [one, two, three] = new Ordering(ws.state).ownLabels();
    assert.ok(
      one !== undefined && two !== undefined && three !== undefined,
      "There are three labels",
    );
    ws.state = {
      ...ws.state,
      label: new Map(
        [one, two, three].map((label) => [
          label.id,
          { ...label, order: one.order },
        ]),
      ),
    };
    const [, , last] = new Ordering(ws.state).ownLabels();
    const [first] = new Ordering(ws.state).ownLabels();
    const [lastId, firstId] = [last?.id ?? "", first?.id ?? ""];
    ws.run(
      new OrderActions(ws.context()).placeBeside(
        "label",
        lastId,
        firstId,
        true,
      ),
    );
    expect(new Ordering(ws.state).ownLabels().map(({ id }) => id)[1]).toBe(
      lastId,
    );
  });
});

describe("placeByOne", () => {
  it("moves one place, and stops at either end", () => {
    const ws = Shelf.shelf();
    const step = (by: -1 | 1): void => {
      ws.run(
        new OrderActions(ws.context()).placeByOne(
          "project",
          ws.projectId("Birch"),
          by,
        ),
      );
    };
    step(-1);
    expect(Shelf.listed(ws)).toStrictEqual(["Birch", "Ash", "-Acorn", "Cedar"]);
    step(-1);
    expect(Shelf.listed(ws)[0]).toBe("Birch");
    step(1);
    step(1);
    expect(Shelf.listed(ws)).toStrictEqual(["Ash", "-Acorn", "Cedar", "Birch"]);
  });
});
