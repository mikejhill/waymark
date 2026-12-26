/** @file Tests for undo: it takes back an action, and only that action. */

import { describe, expect, it } from "vitest";

import {
  applyCommand,
  doneOf,
  ENTITY_KINDS,
  undoCommands,
  type Command,
  type Done,
  type WorkspaceState,
} from "../src/index.ts";
import {
  applyAll,
  nextId,
  project,
  put,
  section,
  seeded,
  T1,
  T2,
  task,
} from "./fixtures.ts";

const CONTEXT = { now: new Date("2026-12-17T12:00:00.000Z"), newId: nextId };

/** Run one action's commands. */
function act(
  before: WorkspaceState,
  commands: readonly Command[],
): { state: WorkspaceState; done: Done } {
  let state = before;
  const changes = commands.flatMap((command) => {
    const result = applyCommand(state, command);
    state = result.state;
    return result.changes;
  });
  return { state, done: doneOf(before, changes) };
}

/** A state after undoing an action. */
function undone(state: WorkspaceState, done: Done): WorkspaceState {
  return applyAll(state, undoCommands(state, done, CONTEXT));
}

/** Every live entity, without the time it last changed. */
function live(state: WorkspaceState): unknown[] {
  return ENTITY_KINDS.flatMap((kind) =>
    [...state[kind].values()]
      .filter((entity) => entity.deletedAt === null)
      .map((entity) => ({ ...entity, updatedAt: "" }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  );
}

/** A command that trashes something. */
function trash(
  kind: "task" | "project" | "section",
  entityId: string,
): Command {
  return { id: nextId(), type: "delete", at: T1, kind, entityId };
}

/** A command that changes a task. */
function edit(
  id: string,
  changes: Extract<
    Extract<Command, { type: "update" }>["target"],
    { kind: "task" }
  >["changes"],
): Command {
  return {
    id: nextId(),
    type: "update",
    at: T2,
    target: { kind: "task", id, changes },
  };
}

/** A project `p1` with section `s1`, task `t1` in it, and its sub-task `a1`. */
function home(): WorkspaceState {
  return applyAll(seeded(), [
    put({
      kind: "task",
      value: task({ projectId: "p1", sectionId: "s1", title: "Parent" }),
    }),
    put({
      kind: "task",
      value: task({
        id: "a1",
        projectId: "p1",
        sectionId: "s1",
        parentId: "t1",
        title: "Child",
      }),
    }),
  ]);
}

describe("undo", () => {
  it.each<[string, Command[]]>([
    ["an add", [put({ kind: "task", value: task({ id: "new" }) })]],
    ["an edit", [edit("t1", { title: "Edited", priority: 1 })]],
    [
      "a completion",
      [
        {
          id: "done",
          type: "complete",
          at: T1,
          taskId: "t1",
          today: "2026-12-17",
        },
      ],
    ],
    ["a deleted parent", [trash("task", "t1")]],
    ["a deleted project", [trash("project", "p1")]],
    ["a purge", [{ id: "x", type: "purge", kind: "project", entityId: "p1" }]],
    [
      "a section deleted after its tasks left it",
      [
        edit("t1", { sectionId: null }),
        edit("a1", { sectionId: null }),
        trash("section", "s1"),
      ],
    ],
    [
      "a task moved into a project made for it",
      [
        put({ kind: "project", value: project({ id: "p2", name: "New" }) }),
        edit("a1", { projectId: "p2", sectionId: null, parentId: null }),
      ],
    ],
  ])("takes back %s", (_name, commands) => {
    const before = home();
    const { state, done } = act(before, commands);
    expect(live(state)).not.toStrictEqual(live(before));
    expect(live(undone(state, done))).toStrictEqual(live(before));
  });

  it("keeps what changed since, and still takes back the rest", () => {
    const { state, done } = act(home(), [
      edit("t1", { title: "Mine", priority: 1 }),
    ]);
    const later = applyAll(state, [edit("t1", { title: "Theirs" })]);
    expect(undone(later, done).task.get("t1")).toMatchObject({
      title: "Theirs",
      priority: 4,
    });
  });

  it("has nothing to do when everything changed since", () => {
    const { state, done } = act(home(), [edit("t1", { title: "Mine" })]);
    const later = applyAll(state, [edit("t1", { title: "Theirs" })]);
    expect(undoCommands(later, done, CONTEXT)).toStrictEqual([]);
  });

  it("puts what it made in the trash, with what others added to it", () => {
    const { state, done } = act(home(), [
      put({ kind: "project", value: project({ id: "p2", name: "New" }) }),
    ]);
    const later = applyAll(state, [
      put({
        kind: "task",
        value: task({ id: "theirs", projectId: "p2", sectionId: null }),
      }),
    ]);
    const after = undone(later, done);
    expect(after.project.get("p2")?.deletedAt).not.toBeNull();
    expect(after.task.get("theirs")?.deletedAt).not.toBeNull();
  });

  it("brings back a deleted tree with one command", () => {
    const { state, done } = act(home(), [trash("project", "p1")]);
    expect(undoCommands(state, done, CONTEXT)).toMatchObject([
      { type: "restore", kind: "project", entityId: "p1" },
    ]);
  });

  it("leaves a project that came back with a task when something else is in it now", () => {
    const start = applyAll(home(), [
      put({
        kind: "task",
        value: task({ id: "b1", projectId: "p1", sectionId: "s1" }),
      }),
      trash("project", "p1"),
    ]);
    const restore = (entityId: string): Command => ({
      id: nextId(),
      type: "restore",
      at: T2,
      kind: "task",
      entityId,
    });
    const { state, done } = act(start, [restore("a1")]);
    const after = undone(applyAll(state, [restore("b1")]), done);
    expect(after.task.get("a1")?.deletedAt).not.toBeNull();
    expect(after.task.get("b1")?.deletedAt).toBeNull();
    expect(after.project.get("p1")?.deletedAt).toBeNull();
  });

  it("keeps a tree together in the trash when it takes back a restore", () => {
    const start = home();
    const deleted = act(start, [trash("task", "t1")]);
    const restored = act(deleted.state, [
      { id: nextId(), type: "restore", at: T2, kind: "task", entityId: "a1" },
    ]);
    const again = undone(restored.state, restored.done);
    expect(live(undone(again, deleted.done))).toStrictEqual(live(start));
  });

  it("takes sub-tasks others added along when it takes back a move", () => {
    const { state, done } = act(home(), [
      edit("t1", { projectId: "inbox", sectionId: null }),
    ]);
    expect(state.task.get("a1")).toMatchObject({ projectId: "inbox" });
    const later = applyAll(state, [
      put({
        kind: "task",
        value: task({ id: "new", projectId: "inbox", parentId: "t1" }),
      }),
    ]);
    expect(undone(later, done).task.get("new")).toMatchObject({
      projectId: "p1",
      sectionId: "s1",
      parentId: "t1",
    });
  });

  it("keeps a setting that changed since it was made", () => {
    const setting = (value: string): Command =>
      put({
        kind: "setting",
        value: {
          id: "theme",
          value,
          createdAt: T1,
          updatedAt: T1,
          deletedAt: null,
        },
      });
    const { state, done } = act(home(), [setting("dark")]);
    expect(undone(state, done).setting.has("theme")).toBe(false);
    const later = applyAll(state, [setting("light")]);
    expect(undoCommands(later, done, CONTEXT)).toStrictEqual([]);
  });

  it("does not bring back what someone removed for good", () => {
    const { state, done } = act(home(), [trash("task", "a1")]);
    const later = applyAll(state, [
      { id: nextId(), type: "purge", kind: "task", entityId: "a1" },
    ]);
    expect(undoCommands(later, done, CONTEXT)).toStrictEqual([]);
  });
});

describe("restoring from a place that is in the trash", () => {
  it("takes a task out of its trashed parent", () => {
    const state = applyAll(home(), [
      trash("task", "t1"),
      { id: nextId(), type: "restore", at: T2, kind: "task", entityId: "a1" },
    ]);
    expect(state.task.get("a1")).toMatchObject({
      deletedAt: null,
      parentId: null,
      sectionId: "s1",
    });
  });

  it("brings back the project of a task, and only that task", () => {
    const state = applyAll(home(), [
      put({
        kind: "section",
        value: section({ id: "s2", projectId: "p1" }),
      }),
      trash("project", "p1"),
      { id: nextId(), type: "restore", at: T2, kind: "task", entityId: "t1" },
    ]);
    expect(state.project.get("p1")?.deletedAt).toBeNull();
    expect(state.section.get("s2")?.deletedAt).toBe(T1);
    expect(state.task.get("t1")).toMatchObject({
      deletedAt: null,
      sectionId: null,
    });
    expect(state.task.get("a1")).toMatchObject({
      deletedAt: null,
      sectionId: null,
      parentId: "t1",
    });
  });
});
