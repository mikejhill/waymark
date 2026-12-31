/** @file Tests for the colors of projects: which each gets by itself, and which is chosen. */

import { describe, expect, it } from "vitest";

import {
  EntityActions,
  ProjectActions,
  ProjectColors,
} from "../src/workspace/index.ts";
import { INBOX } from "./fakes.ts";
import { Workspace } from "./workspace-fixtures.ts";

/** Fills a workspace with projects, and reads their hues. */
class Paints {
  /** A workspace with so many projects, named by their number. */
  static projects(count: number): Workspace {
    const ws = new Workspace();
    for (let index = 0; index < count; index += 1) {
      Paints.add(ws, index);
    }
    return ws;
  }

  /** Add a project, a minute after the one before it. */
  static add(ws: Workspace, index: number): void {
    const now = new Date(ws.now.getTime() + index * 60_000);
    ws.run(
      new ProjectActions({ ...ws.context(), now }).add(
        `P${String(index)}`,
        null,
      ),
    );
  }

  /** The hue of each project. */
  static hues(ws: Workspace, count: number): (number | undefined)[] {
    return Array.from({ length: count }, (_, index) => Paints.hue(ws, index));
  }

  /** The hue of one project. */
  static hue(ws: Workspace, index: number): number | undefined {
    return new ProjectColors(ws.state).hueOf(ws.projectId(`P${String(index)}`));
  }

  /** Choose a color for a project. */
  static choose(ws: Workspace, index: number, color: string): void {
    const project = ws.state.project.get(ws.projectId(`P${String(index)}`));
    if (project !== undefined) {
      ws.run(ProjectColors.choose(ws.context(), project, color));
    }
  }
}

describe("project colors", () => {
  it("differ for the first ten projects, and none is the red of what is late", () => {
    const hues = Paints.hues(Paints.projects(10), 10);

    expect(new Set(hues).size).toBe(10);
    expect(hues).not.toContain(undefined);
    expect(hues).not.toContain(ProjectColors.hues.red);
  });

  it("begin again after that, each still with a color", () => {
    const hues = Paints.hues(Paints.projects(13), 13);

    expect(hues).not.toContain(undefined);
    expect(new Set(hues).size).toBe(10);
  });

  it("stay as they are when a project is added or another gets a color", () => {
    const ws = Paints.projects(4);
    const before = Paints.hues(ws, 4);
    Paints.add(ws, 4);
    Paints.choose(ws, 4, "red");

    expect(Paints.hues(ws, 4)).toStrictEqual(before);
    expect(Paints.hue(ws, 4)).toBe(ProjectColors.hues.red);

    // Whichever it is, also the oldest, whose first pick others had to give way to.
    for (const [index, color] of ["red", ProjectColors.none].entries()) {
      Paints.choose(ws, index, color);
    }
    expect(Paints.hues(ws, 4).slice(2)).toStrictEqual(before.slice(2));
  });

  it("can be none, and go back to automatic, also from a name that is unknown", () => {
    const ws = Paints.projects(1);
    const first = Paints.hue(ws, 0);
    const chosen = (): string[] =>
      [...ws.state.project.values()]
        .filter(({ isInbox }) => !isInbox)
        .map((project) => ProjectColors.chosen(project));

    Paints.choose(ws, 0, ProjectColors.none);
    expect(Paints.hue(ws, 0)).toBeUndefined();
    expect(chosen()).toStrictEqual([ProjectColors.none]);

    Paints.choose(ws, 0, "berry_red");
    expect(Paints.hue(ws, 0)).toBe(first);
    expect(chosen()).toStrictEqual([ProjectColors.automatic]);
  });

  it("are not for the Inbox or a deleted project", () => {
    const ws = Paints.projects(1);
    const id = ws.projectId("P0");
    ws.run(new EntityActions(ws.context()).trash("project", id));

    expect(new ProjectColors(ws.state).hueOf(id)).toBeUndefined();
    expect(new ProjectColors(ws.state).hueOf(INBOX.id)).toBeUndefined();
  });
});
