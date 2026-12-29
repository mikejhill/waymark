/** @file Tests for where new tasks go: the lines of a view, and what the keys are at. */

import { beforeEach, describe, expect, it } from "vitest";

import {
  AddPlaces,
  EntityActions,
  ProjectActions,
  ReadingContexts,
  TaskLineActions,
  ViewResolver,
  type AddDefaults,
  type AddSpot,
  type DisplayOptions,
  type ResolvedView,
  type TaskGroup,
  type ViewRef,
} from "../src/workspace/index.ts";
import { Workspace, Workspaces } from "./workspace-fixtures.ts";

const EVERYTHING: ViewRef = { kind: "builtin", id: "everything" };
const TODAY: ViewRef = { kind: "builtin", id: "today" };

/** A workspace with a project, Boat, whose section Jibs has a task. */
class Harbor {
  readonly ws = new Workspace();

  constructor() {
    const { ws } = this;
    ws.run(new ProjectActions(ws.context()).add("Boat", null));
    ws.run(new ProjectActions(ws.context()).addSection(this.boat, "Jibs"));
    this.add("Patch #Boat /Jibs");
  }

  /** The project. */
  get boat(): string {
    return this.ws.projectId("Boat");
  }

  /** The section. */
  get jibs(): string {
    return [...this.ws.state.section.keys()][0] ?? "";
  }

  /** Add a task from a line. */
  add(line: string): void {
    this.ws.run(
      new TaskLineActions(this.ws.context()).add(
        this.ws.draft(line),
        Workspaces.noDefaults,
      ),
    );
  }

  /** A view as it is now. */
  view(ref: ViewRef): ResolvedView {
    return new ViewResolver(this.ws.state).resolve(ref, this.ws.now);
  }

  /** The titles of the groups of a view that end in a line; `null` first for the view's own. */
  lines(
    ref: ViewRef,
    layout: DisplayOptions["layout"] = "list",
  ): (string | null)[] {
    const view = this.view(ref);
    const lines = new AddPlaces(this.ws.state).linesOf(ref, view, layout);
    return [
      ...(lines.own ? [null] : []),
      ...view.groups
        .filter(({ key }) => lines.groups.has(key))
        .map(({ title }) => title),
    ];
  }

  /** What a task gets on a page when the keys are somewhere. */
  defaults(ref: ViewRef, spot: AddSpot): AddDefaults {
    const { state, now } = this.ws;
    return new AddPlaces(state).defaultsAt(
      ref,
      this.view(ref),
      spot,
      new ReadingContexts(state).localDate(now),
    );
  }
}

describe("AddPlaces", () => {
  let harbor: Harbor;

  beforeEach(() => {
    harbor = new Harbor();
  });

  it("has a line in every project and section of Everything, and no other", () => {
    expect(harbor.lines(EVERYTHING)).toStrictEqual(["Inbox", "Boat", "Jibs"]);
  });

  it("has one line on Everything where a layout draws no groups to add to", () => {
    for (const layout of ["table", "month"] as const) {
      expect(harbor.lines(EVERYTHING, layout)).toStrictEqual([null]);
    }
  });

  it("has a line in the sections of a project besides its own", () => {
    expect(harbor.lines({ kind: "project", id: harbor.boat })).toStrictEqual([
      null,
      "Jibs",
    ]);
  });

  it("has only its own where groups are not places, and none in the trash", () => {
    expect(harbor.lines(TODAY)).toStrictEqual([null]);
    expect(harbor.lines({ kind: "trash" })).toStrictEqual([]);
  });

  it("has none in a project that is put away", () => {
    const { ws, boat } = harbor;
    ws.run(new ProjectActions(ws.context()).setArchived(boat, true));
    expect(harbor.lines({ kind: "project", id: boat })).toStrictEqual([]);
    expect(
      harbor.defaults(EVERYTHING, { task: ws.task("Patch") }),
    ).toStrictEqual(harbor.defaults(EVERYTHING, {}));
  });

  it("gives a task the project and section of the one the keys are at", () => {
    expect(
      harbor.defaults(TODAY, { task: harbor.ws.task("Patch") }),
    ).toStrictEqual({
      projectId: harbor.boat,
      sectionId: harbor.jibs,
      due: "today",
      labels: [],
    });
  });

  it("gives it those of a heading, and else what the page has", () => {
    const [, group] = harbor.view(EVERYTHING).groups;
    expect(harbor.defaults(EVERYTHING, { group })).toMatchObject({
      projectId: harbor.boat,
      sectionId: null,
    });
    expect(harbor.defaults(EVERYTHING, {})).toStrictEqual(
      Workspaces.noDefaults,
    );
    expect(harbor.defaults(TODAY, {}).due).toBe("today");
  });

  it("leaves out a section that is gone", () => {
    const { ws, jibs } = harbor;
    const task = ws.task("Patch");
    ws.run(new EntityActions(ws.context()).trash("section", jibs));
    expect(harbor.defaults(TODAY, { task }).sectionId).toBeNull();
  });

  it("gives it the day or the label of a group", () => {
    const [first] = harbor.view(TODAY).groups;
    const under = (drop: NonNullable<TaskGroup["drop"]>): AddDefaults => {
      const base = first ?? harbor.view(EVERYTHING).groups[0];
      if (base === undefined) {
        throw new Error("No group");
      }
      const { key, title, sectionId, nodes } = base;
      const group = { key, title, sectionId, nodes, drop };
      return harbor.defaults(TODAY, { group });
    };
    expect(under({ kind: "date", date: "2030-01-02" }).due).toMatchObject({
      date: "2030-01-02",
      time: null,
    });
    expect(under({ kind: "date", date: null }).due).toBeNull();
    expect(under({ kind: "label", label: "deck" }).labels).toStrictEqual([
      "deck",
    ]);
  });
});
