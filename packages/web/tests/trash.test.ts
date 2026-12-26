/** @file Tests for what the Trash lists, and what comes back from it (P4). */

import { describe, expect, it } from "vitest";

import {
  CommentActions,
  TeamActions,
  LabelNames,
  ProjectActions,
  TaskLineActions,
  TemplateActions,
  EntityActions,
  ViewResolver,
  TrashContents,
  type ThingKind,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Fills a workspace, and throws parts of it away. */
class Garden {
  /** A project with a section and tasks, one of them below another. */
  static garden(): Workspace {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Garden", null));
    const projectId = ws.projectId("Garden");
    ws.run(new ProjectActions(ws.context()).addSection(projectId, "Beds"));
    const sectionId = [...ws.state.section.keys()][0] ?? "";
    for (const [title, place] of [
      ["Rake", null],
      ["Weed", sectionId],
    ] as const) {
      const defaults = {
        ...Workspaces.noDefaults,
        projectId,
        sectionId: place,
      };
      ws.run(new TaskLineActions(ws.context()).add(ws.draft(title), defaults));
    }
    return ws;
  }

  /** The only section of a workspace. */
  static sectionOf(ws: Workspace): string {
    return [...ws.state.section.keys()][0] ?? "";
  }

  /** Delete something, a second after whatever was deleted before. */
  static discard(ws: Workspace, kind: ThingKind | "task", id: string): void {
    const after = [...ws.state.task.values(), ...ws.state.section.values()]
      .map(({ deletedAt }) => Date.parse(deletedAt ?? ws.now.toISOString()))
      .reduce((a, b) => Math.max(a, b), 0);
    ws.run(
      new EntityActions({ ...ws.context(), now: new Date(after + 1000) }).trash(
        kind,
        id,
      ),
    );
  }

  /** What the Trash lists: each thing with its tasks, then the tasks. */
  static listed(ws: Workspace): {
    things: (readonly [string, string, string | null, string[]])[];
    tasks: string[];
  } {
    const { things, tasks } = new TrashContents(ws.state).all();
    return {
      things: things.map((thing) => [
        thing.noun,
        thing.name,
        thing.place,
        thing.tasks.map(({ title }) => title).sort(),
      ]),
      tasks: tasks.map(
        ({ task, depth }) => `${"  ".repeat(depth)}${task.title}`,
      ),
    };
  }

  /** The names of the things the Trash lists, in order. */
  static names(ws: Workspace): string[] {
    return new TrashContents(ws.state)
      .all()
      .things.map(({ name }) => name)
      .sort();
  }
}

describe("the trash", () => {
  it("lists a project once, with the tasks that went along", () => {
    const ws = Garden.garden();
    Garden.discard(ws, "project", ws.projectId("Garden"));
    expect(Garden.listed(ws)).toStrictEqual({
      things: [["Project", "Garden", null, ["Rake", "Weed"]]],
      tasks: [],
    });
    expect(
      new ViewResolver(ws.state).resolve({ kind: "trash" }, ws.now).count,
    ).toBe(1);
    ws.run(
      new EntityActions(ws.context()).restore(
        "project",
        ws.projectId("Garden"),
      ),
    );
    expect(Garden.listed(ws)).toStrictEqual({ things: [], tasks: [] });
  });

  it("keeps apart what was deleted at another time, newest first", () => {
    const ws = Garden.garden();
    Garden.discard(ws, "task", ws.task("Rake").id);
    Garden.discard(ws, "section", Garden.sectionOf(ws));
    Garden.discard(ws, "project", ws.projectId("Garden"));
    expect(Garden.listed(ws)).toStrictEqual({
      things: [
        ["Project", "Garden", null, []],
        ["Section", "Beds", "Garden", ["Weed"]],
      ],
      tasks: ["Rake"],
    });
    ws.run(
      new EntityActions(ws.context()).restore("section", Garden.sectionOf(ws)),
    );
    // The project comes back too, for the section to be seen.
    expect(Garden.listed(ws)).toStrictEqual({ things: [], tasks: ["Rake"] });
  });

  it("shows sub-tasks below the task they were deleted with", () => {
    const ws = Garden.garden();
    const parent = ws.task("Rake");
    const child = { ...parent, id: "child", title: "Leaves" };
    ws.state = {
      ...ws.state,
      task: new Map(ws.state.task).set("child", {
        ...child,
        parentId: parent.id,
      }),
    };
    Garden.discard(ws, "task", parent.id);
    expect(Garden.listed(ws).tasks).toStrictEqual(["Rake", "  Leaves"]);
  });

  it("lists labels and comments, but not a comment whose task is gone", () => {
    const ws = Garden.garden();
    ws.run(new LabelNames(ws.context()).add("mud"));
    const taskId = ws.task("Rake").id;
    ws.run(
      new CommentActions(ws.context()).add(
        { kind: "task", id: taskId },
        "Wet\nsoil",
        [],
      ),
    );
    Garden.discard(ws, "label", [...ws.state.label.keys()][0] ?? "");
    Garden.discard(ws, "comment", [...ws.state.comment.keys()][0] ?? "");
    const things = [
      ["Label", "mud", null, []],
      ["Comment", "Wet", "Rake", []],
    ];
    expect(new Set(Garden.listed(ws).things)).toStrictEqual(new Set(things));
    ws.run(
      new EntityActions({
        ...ws.context(),
        now: new Date(ws.now.getTime() + 60_000),
      }).trash("task", taskId),
    );
    expect(Garden.listed(ws)).toStrictEqual({
      things: [things[0]],
      tasks: ["Rake"],
    });
  });

  it("brings back a team, and what is in it once the team is back", () => {
    const ws = new Workspace();
    ws.run(new TeamActions(ws.context()).addTeam("Crew"));
    const teamId = [...ws.state.team.keys()][0] ?? "";
    ws.run(new ProjectActions(ws.context()).add("Maps", null, teamId));
    ws.run(new TeamActions(ws.context()).addFolder(teamId, "Shelf"));
    ws.run(new EntityActions(ws.context()).addView("Soon", "p1"));
    ws.run(new TemplateActions(ws.context()).add("Trip", "Pack"));
    const folderId = [...ws.state.folder.keys()][0] ?? "";
    Garden.discard(ws, "folder", folderId);
    ws.run(
      new EntityActions({
        ...ws.context(),
        now: new Date(ws.now.getTime() + 60_000),
      }).trash("team", teamId),
    );
    Garden.discard(ws, "view", [...ws.state.view.keys()][0] ?? "");
    Garden.discard(ws, "template", [...ws.state.template.keys()][0] ?? "");
    expect(Garden.names(ws)).toStrictEqual(["Crew", "Soon", "Trip"]);
    for (const { kind, id } of new TrashContents(ws.state).all().things) {
      ws.run(new EntityActions(ws.context()).restore(kind, id));
    }
    expect(ws.state.project.get(ws.projectId("Maps"))?.deletedAt).toBeNull();
    expect(Garden.names(ws)).toStrictEqual(["Shelf"]);
    ws.run(new EntityActions(ws.context()).restore("folder", folderId));
    expect(Garden.names(ws)).toStrictEqual([]);
  });

  it("does not offer a label whose name another one has now", () => {
    const ws = new Workspace();
    ws.run(new LabelNames(ws.context()).add("Work"));
    Garden.discard(ws, "label", [...ws.state.label.keys()][0] ?? "");
    expect(new TrashContents(ws.state).all().things[0]?.restorable).toBe(true);
    ws.run(new LabelNames(ws.context()).add("work"));
    expect(new TrashContents(ws.state).all().things[0]).toMatchObject({
      nameTaken: true,
      restorable: false,
    });
  });

  it("does not offer what would bring back a project that is not the user's", () => {
    const ws = Workspaces.team();
    ws.run(
      new ProjectActions(ws.context()).addSection(
        ws.projectId("Trip"),
        "Ferry",
      ),
    );
    ws.state = { ...ws.state, userId: "sam" };
    Garden.discard(ws, "section", Garden.sectionOf(ws));
    const offered = (): boolean[] =>
      new TrashContents(ws.state).all().things.map((thing) => thing.restorable);
    expect(offered()).toStrictEqual([true]);
    ws.state = { ...ws.state, userId: "ana" };
    Garden.discard(ws, "project", ws.projectId("Trip"));
    expect(offered()).toStrictEqual([true, true]);
    ws.state = { ...ws.state, userId: "sam" };
    expect(offered()).toStrictEqual([false, false]);
  });

  it("offers a shared project only to its owner", () => {
    const ws = Workspaces.team();
    Garden.discard(ws, "project", ws.projectId("Trip"));
    const restorable = (): boolean[] =>
      new TrashContents(ws.state).all().things.map((thing) => thing.restorable);
    expect(restorable()).toStrictEqual([true]);
    ws.state = { ...ws.state, userId: "sam" };
    expect(restorable()).toStrictEqual([false]);
  });
});
