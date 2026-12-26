/** @file Tests for what the Trash lists, and what comes back from it (P4). */

import { describe, expect, it } from "vitest";

import {
  CommentActions,
  addFolder,
  LabelNames,
  ProjectActions,
  TaskLineActions,
  addTeam,
  addTemplate,
  EntityActions,
  resolveView,
  trashOf,
  type ThingKind,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, team, Workspace } from "./workspace-fixtures.ts";

/** A project with a section and tasks, one of them below another. */
function garden(): Workspace {
  const ws = new Workspace();
  ws.run(new ProjectActions(ws.context()).add("Garden", null));
  const projectId = ws.projectId("Garden");
  ws.run(new ProjectActions(ws.context()).addSection(projectId, "Beds"));
  const sectionId = [...ws.state.section.keys()][0] ?? "";
  for (const [title, place] of [
    ["Rake", null],
    ["Weed", sectionId],
  ] as const) {
    const defaults = { ...NO_DEFAULTS, projectId, sectionId: place };
    ws.run(new TaskLineActions(ws.context()).add(ws.draft(title), defaults));
  }
  return ws;
}

/** The only section of a workspace. */
function sectionOf(ws: Workspace): string {
  return [...ws.state.section.keys()][0] ?? "";
}

/** Delete something, a second after whatever was deleted before. */
function discard(ws: Workspace, kind: ThingKind | "task", id: string): void {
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
function listed(ws: Workspace): {
  things: (readonly [string, string, string | null, string[]])[];
  tasks: string[];
} {
  const { things, tasks } = trashOf(ws.state);
  return {
    things: things.map((thing) => [
      thing.noun,
      thing.name,
      thing.place,
      thing.tasks.map(({ title }) => title).sort(),
    ]),
    tasks: tasks.map(({ task, depth }) => `${"  ".repeat(depth)}${task.title}`),
  };
}

/** The names of the things the Trash lists, in order. */
function names(ws: Workspace): string[] {
  return trashOf(ws.state)
    .things.map(({ name }) => name)
    .sort();
}

describe("the trash", () => {
  it("lists a project once, with the tasks that went along", () => {
    const ws = garden();
    discard(ws, "project", ws.projectId("Garden"));
    expect(listed(ws)).toStrictEqual({
      things: [["Project", "Garden", null, ["Rake", "Weed"]]],
      tasks: [],
    });
    expect(resolveView(ws.state, { kind: "trash" }, ws.now).count).toBe(1);
    ws.run(
      new EntityActions(ws.context()).restore(
        "project",
        ws.projectId("Garden"),
      ),
    );
    expect(listed(ws)).toStrictEqual({ things: [], tasks: [] });
  });

  it("keeps apart what was deleted at another time, newest first", () => {
    const ws = garden();
    discard(ws, "task", ws.task("Rake").id);
    discard(ws, "section", sectionOf(ws));
    discard(ws, "project", ws.projectId("Garden"));
    expect(listed(ws)).toStrictEqual({
      things: [
        ["Project", "Garden", null, []],
        ["Section", "Beds", "Garden", ["Weed"]],
      ],
      tasks: ["Rake"],
    });
    ws.run(new EntityActions(ws.context()).restore("section", sectionOf(ws)));
    // The project comes back too, for the section to be seen.
    expect(listed(ws)).toStrictEqual({ things: [], tasks: ["Rake"] });
  });

  it("shows sub-tasks below the task they were deleted with", () => {
    const ws = garden();
    const parent = ws.task("Rake");
    const child = { ...parent, id: "child", title: "Leaves" };
    ws.state = {
      ...ws.state,
      task: new Map(ws.state.task).set("child", {
        ...child,
        parentId: parent.id,
      }),
    };
    discard(ws, "task", parent.id);
    expect(listed(ws).tasks).toStrictEqual(["Rake", "  Leaves"]);
  });

  it("lists labels and comments, but not a comment whose task is gone", () => {
    const ws = garden();
    ws.run(new LabelNames(ws.context()).add("mud"));
    const taskId = ws.task("Rake").id;
    ws.run(
      new CommentActions(ws.context()).add(
        { kind: "task", id: taskId },
        "Wet\nsoil",
        [],
      ),
    );
    discard(ws, "label", [...ws.state.label.keys()][0] ?? "");
    discard(ws, "comment", [...ws.state.comment.keys()][0] ?? "");
    const things = [
      ["Label", "mud", null, []],
      ["Comment", "Wet", "Rake", []],
    ];
    expect(new Set(listed(ws).things)).toStrictEqual(new Set(things));
    ws.run(
      new EntityActions({
        ...ws.context(),
        now: new Date(ws.now.getTime() + 60_000),
      }).trash("task", taskId),
    );
    expect(listed(ws)).toStrictEqual({ things: [things[0]], tasks: ["Rake"] });
  });

  it("brings back a team, and what is in it once the team is back", () => {
    const ws = new Workspace();
    ws.run(addTeam(ws.context(), "Crew"));
    const teamId = [...ws.state.team.keys()][0] ?? "";
    ws.run(new ProjectActions(ws.context()).add("Maps", null, teamId));
    ws.run(addFolder(ws.context(), teamId, "Shelf"));
    ws.run(new EntityActions(ws.context()).addView("Soon", "p1"));
    ws.run(addTemplate(ws.context(), "Trip", "Pack"));
    const folderId = [...ws.state.folder.keys()][0] ?? "";
    discard(ws, "folder", folderId);
    ws.run(
      new EntityActions({
        ...ws.context(),
        now: new Date(ws.now.getTime() + 60_000),
      }).trash("team", teamId),
    );
    discard(ws, "view", [...ws.state.view.keys()][0] ?? "");
    discard(ws, "template", [...ws.state.template.keys()][0] ?? "");
    expect(names(ws)).toStrictEqual(["Crew", "Soon", "Trip"]);
    for (const { kind, id } of trashOf(ws.state).things) {
      ws.run(new EntityActions(ws.context()).restore(kind, id));
    }
    expect(ws.state.project.get(ws.projectId("Maps"))?.deletedAt).toBeNull();
    expect(names(ws)).toStrictEqual(["Shelf"]);
    ws.run(new EntityActions(ws.context()).restore("folder", folderId));
    expect(names(ws)).toStrictEqual([]);
  });

  it("does not offer a label whose name another one has now", () => {
    const ws = new Workspace();
    ws.run(new LabelNames(ws.context()).add("Work"));
    discard(ws, "label", [...ws.state.label.keys()][0] ?? "");
    expect(trashOf(ws.state).things[0]?.restorable).toBe(true);
    ws.run(new LabelNames(ws.context()).add("work"));
    expect(trashOf(ws.state).things[0]).toMatchObject({
      nameTaken: true,
      restorable: false,
    });
  });

  it("does not offer what would bring back a project that is not the user's", () => {
    const ws = team();
    ws.run(
      new ProjectActions(ws.context()).addSection(
        ws.projectId("Trip"),
        "Ferry",
      ),
    );
    ws.state = { ...ws.state, userId: "sam" };
    discard(ws, "section", sectionOf(ws));
    const offered = (): boolean[] =>
      trashOf(ws.state).things.map((thing) => thing.restorable);
    expect(offered()).toStrictEqual([true]);
    ws.state = { ...ws.state, userId: "ana" };
    discard(ws, "project", ws.projectId("Trip"));
    expect(offered()).toStrictEqual([true, true]);
    ws.state = { ...ws.state, userId: "sam" };
    expect(offered()).toStrictEqual([false, false]);
  });

  it("offers a shared project only to its owner", () => {
    const ws = team();
    discard(ws, "project", ws.projectId("Trip"));
    const restorable = (): boolean[] =>
      trashOf(ws.state).things.map((thing) => thing.restorable);
    expect(restorable()).toStrictEqual([true]);
    ws.state = { ...ws.state, userId: "sam" };
    expect(restorable()).toStrictEqual([false]);
  });
});
