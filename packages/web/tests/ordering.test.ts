/** @file Tests for arranging projects, labels, and filters by hand. */

import { describe, expect, it } from "vitest";

import type { Project } from "@waymark/core";

import {
  addLabel,
  addProject,
  addTeam,
  ownLabels,
  placeBeside,
  holdsProjects,
  placeByOne,
  placeInside,
  projectsAround,
  projectTree,
  setArchived,
  teamsOf,
} from "../src/workspace/index.js";
import { Workspace } from "./workspace-fixtures.js";

/** A workspace with projects at the top, and one under the first. */
function shelf(): Workspace {
  const ws = new Workspace();
  for (const name of ["Ash", "Birch", "Cedar"]) {
    ws.run(addProject(ws.context(), name, null));
  }
  ws.run(addProject(ws.context(), "Acorn", ws.projectId("Ash")));
  return ws;
}

/** The projects as the sidebar lists them, those under another set in. */
function listed(ws: Workspace): string[] {
  return projectTree(ws.state).map(
    ({ project, depth }) => `${"-".repeat(depth)}${project.name}`,
  );
}

/** Put a project beside another. */
function move(
  ws: Workspace,
  name: string,
  other: string,
  after: boolean,
): void {
  ws.run(
    placeBeside(
      ws.context(),
      "project",
      ws.projectId(name),
      ws.projectId(other),
      after,
    ),
  );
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
    const ws = shelf();
    const ash = ws.projectId("Ash");
    ws.run(placeInside(ws.context(), projectOf(ws, "Birch"), ash));
    expect(listed(ws)).toEqual(["Ash", "-Acorn", "-Birch", "Cedar"]);
    expect(placeInside(ws.context(), projectOf(ws, "Birch"), ash)).toEqual([]);
    ws.run(placeInside(ws.context(), projectOf(ws, "Acorn"), null));
    expect(listed(ws)).toEqual(["Ash", "-Birch", "Cedar", "Acorn"]);
  });

  it("offers no project under itself, and none that would be too deep", () => {
    const ws = shelf();
    const around = (name: string): string[] =>
      projectsAround(ws.state, projectOf(ws, name)).map(
        ({ project }) => project.name,
      );
    expect(around("Ash")).toEqual(["Birch", "Cedar"]);
    ws.run(addProject(ws.context(), "Bud", ws.projectId("Acorn")));
    ws.run(addProject(ws.context(), "Cup", ws.projectId("Bud")));
    expect(holdsProjects(ws.state, projectOf(ws, "Bud"))).toBe(true);
    expect(holdsProjects(ws.state, projectOf(ws, "Cup"))).toBe(false);
    expect(around("Birch")).toEqual(["Ash", "Acorn", "Bud", "Cedar"]);
    expect(around("Ash")).toEqual([]);
  });
});

describe("placeBeside", () => {
  it("puts a project before or after another", () => {
    const ws = shelf();
    move(ws, "Cedar", "Ash", false);
    expect(listed(ws)).toEqual(["Cedar", "Ash", "-Acorn", "Birch"]);
    move(ws, "Cedar", "Ash", true);
    expect(listed(ws)).toEqual(["Ash", "-Acorn", "Cedar", "Birch"]);
  });

  it("puts a project where the other one hangs", () => {
    const ws = shelf();
    move(ws, "Birch", "Acorn", false);
    expect(listed(ws)).toEqual(["Ash", "-Birch", "-Acorn", "Cedar"]);
    move(ws, "Acorn", "Ash", false);
    expect(listed(ws)).toEqual(["Acorn", "Ash", "-Birch", "Cedar"]);
  });

  it("does nothing under itself, where it already is, or into a team", () => {
    const ws = shelf();
    ws.run(addTeam(ws.context(), "Crew"));
    ws.run(addProject(ws.context(), "Dogwood", null, teamsOf(ws.state)[0]?.id));
    for (const [name, other, after] of [
      ["Ash", "Acorn", true],
      ["Ash", "Birch", false],
      ["Birch", "Ash", true],
      ["Ash", "Ash", false],
      ["Ash", "Dogwood", false],
    ] as const) {
      expect(
        placeBeside(
          ws.context(),
          "project",
          ws.projectId(name),
          ws.projectId(other),
          after,
        ),
      ).toEqual([]);
    }
  });

  it("does nothing with a label dropped on itself", () => {
    const ws = new Workspace();
    for (const name of ["one", "two", "three"]) {
      ws.run(addLabel(ws.context(), name));
    }
    const id = ownLabels(ws.state)[1]?.id ?? "";
    expect(placeBeside(ws.context(), "label", id, id, true)).toEqual([]);
    expect(placeBeside(ws.context(), "label", id, id, false)).toEqual([]);
  });

  it("does not nest projects deeper than they can go", () => {
    const ws = shelf();
    ws.run(addProject(ws.context(), "Bud", ws.projectId("Birch")));
    ws.run(addProject(ws.context(), "Cup", ws.projectId("Acorn")));
    ws.run(addProject(ws.context(), "Dew", ws.projectId("Cup")));
    move(ws, "Ash", "Bud", true);
    expect(listed(ws)[0]).toBe("Ash");
    move(ws, "Acorn", "Bud", true);
    expect(listed(ws)).toContain("---Dew");
  });

  it("lists a project whose parent is archived at the top", () => {
    const ws = shelf();
    ws.run(setArchived(ws.context(), ws.projectId("Ash"), true));
    expect(listed(ws)).toHaveLength(3);
    move(ws, "Cedar", "Acorn", false);
    expect(listed(ws).indexOf("Cedar")).toBe(listed(ws).indexOf("Acorn") - 1);
  });

  it("lists a project under the Inbox at the top", () => {
    const ws = shelf();
    ws.run(addProject(ws.context(), "Elm", "inbox"));
    expect(listed(ws)).toContain("Elm");
  });

  it("tells apart labels that two devices gave one place", () => {
    const ws = new Workspace();
    for (const name of ["one", "two", "three"]) {
      ws.run(addLabel(ws.context(), name));
    }
    const [one, two, three] = ownLabels(ws.state);
    if (one === undefined || two === undefined || three === undefined) {
      throw new Error("There are three labels");
    }
    ws.state = {
      ...ws.state,
      label: new Map(
        [one, two, three].map((label) => [
          label.id,
          { ...label, order: one.order },
        ]),
      ),
    };
    const [, , last] = ownLabels(ws.state);
    const [first] = ownLabels(ws.state);
    const [lastId, firstId] = [last?.id ?? "", first?.id ?? ""];
    ws.run(placeBeside(ws.context(), "label", lastId, firstId, true));
    expect(ownLabels(ws.state).map(({ id }) => id)[1]).toBe(lastId);
  });
});

describe("placeByOne", () => {
  it("moves one place, and stops at either end", () => {
    const ws = shelf();
    const step = (by: -1 | 1): void => {
      ws.run(placeByOne(ws.context(), "project", ws.projectId("Birch"), by));
    };
    step(-1);
    expect(listed(ws)).toEqual(["Birch", "Ash", "-Acorn", "Cedar"]);
    step(-1);
    expect(listed(ws)[0]).toBe("Birch");
    step(1);
    step(1);
    expect(listed(ws)).toEqual(["Ash", "-Acorn", "Cedar", "Birch"]);
  });
});
