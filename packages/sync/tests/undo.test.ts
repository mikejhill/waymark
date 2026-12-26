/** @file Tests for undo: it takes back an action, and only that action. */

import { describe, expect, it } from "vitest";

import {
  CommandRunner,
  Undoing,
  ENTITY_KINDS,
  type Command,
  type Done,
  type WorkspaceState,
} from "../src/index.ts";
import { Sample, T1, T2 } from "./fixtures.ts";

const CONTEXT = {
  now: new Date("2026-12-17T12:00:00.000Z"),
  newId: () => Sample.nextId(),
};

/** Does things to a workspace, and undoes them. */
class Actions {
  /** Run one action's commands. */
  static act(
    before: WorkspaceState,
    commands: readonly Command[],
  ): { state: WorkspaceState; done: Done } {
    let state = before;
    const changes = commands.flatMap((command) => {
      const result = CommandRunner.applyTo(state, command);
      state = result.state;
      return result.changes;
    });
    return { state, done: Undoing.stepsOf(before, changes) };
  }

  /** A state after undoing an action. */
  static undone(state: WorkspaceState, done: Done): WorkspaceState {
    return Sample.applyAll(state, Undoing.commandsFor(state, done, CONTEXT));
  }

  /** Every live entity, without the time it last changed. */
  static live(state: WorkspaceState): unknown[] {
    return ENTITY_KINDS.flatMap((kind) =>
      [...state[kind].values()]
        .filter((entity) => entity.deletedAt === null)
        .map((entity) => ({ ...entity, updatedAt: "" }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    );
  }

  /** A command that trashes something. */
  static trash(
    kind: "task" | "project" | "section",
    entityId: string,
  ): Command {
    return { id: Sample.nextId(), type: "delete", at: T1, kind, entityId };
  }

  /** A command that changes a task. */
  static edit(
    id: string,
    changes: Extract<
      Extract<Command, { type: "update" }>["target"],
      { kind: "task" }
    >["changes"],
  ): Command {
    return {
      id: Sample.nextId(),
      type: "update",
      at: T2,
      target: { kind: "task", id, changes },
    };
  }

  /** A project `p1` with section `s1`, task `t1` in it, and its sub-task `a1`. */
  static home(): WorkspaceState {
    return Sample.applyAll(Sample.seeded(), [
      Sample.put({
        kind: "task",
        value: Sample.task({
          projectId: "p1",
          sectionId: "s1",
          title: "Parent",
        }),
      }),
      Sample.put({
        kind: "task",
        value: Sample.task({
          id: "a1",
          projectId: "p1",
          sectionId: "s1",
          parentId: "t1",
          title: "Child",
        }),
      }),
    ]);
  }
}

describe("undo", () => {
  it.each<[string, Command[]]>([
    [
      "an add",
      [Sample.put({ kind: "task", value: Sample.task({ id: "new" }) })],
    ],
    ["an edit", [Actions.edit("t1", { title: "Edited", priority: 1 })]],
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
    ["a deleted parent", [Actions.trash("task", "t1")]],
    ["a deleted project", [Actions.trash("project", "p1")]],
    ["a purge", [{ id: "x", type: "purge", kind: "project", entityId: "p1" }]],
    [
      "a section deleted after its tasks left it",
      [
        Actions.edit("t1", { sectionId: null }),
        Actions.edit("a1", { sectionId: null }),
        Actions.trash("section", "s1"),
      ],
    ],
    [
      "a task moved into a project made for it",
      [
        Sample.put({
          kind: "project",
          value: Sample.project({ id: "p2", name: "New" }),
        }),
        Actions.edit("a1", {
          projectId: "p2",
          sectionId: null,
          parentId: null,
        }),
      ],
    ],
  ])("takes back %s", (_name, commands) => {
    const before = Actions.home();
    const { state, done } = Actions.act(before, commands);
    expect(Actions.live(state)).not.toStrictEqual(Actions.live(before));
    expect(Actions.live(Actions.undone(state, done))).toStrictEqual(
      Actions.live(before),
    );
  });

  it("keeps what changed since, and still takes back the rest", () => {
    const { state, done } = Actions.act(Actions.home(), [
      Actions.edit("t1", { title: "Mine", priority: 1 }),
    ]);
    const later = Sample.applyAll(state, [
      Actions.edit("t1", { title: "Theirs" }),
    ]);
    expect(Actions.undone(later, done).task.get("t1")).toMatchObject({
      title: "Theirs",
      priority: 4,
    });
  });

  it("has nothing to do when everything changed since", () => {
    const { state, done } = Actions.act(Actions.home(), [
      Actions.edit("t1", { title: "Mine" }),
    ]);
    const later = Sample.applyAll(state, [
      Actions.edit("t1", { title: "Theirs" }),
    ]);
    expect(Undoing.commandsFor(later, done, CONTEXT)).toStrictEqual([]);
  });

  it("puts what it made in the trash, with what others added to it", () => {
    const { state, done } = Actions.act(Actions.home(), [
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "p2", name: "New" }),
      }),
    ]);
    const later = Sample.applyAll(state, [
      Sample.put({
        kind: "task",
        value: Sample.task({ id: "theirs", projectId: "p2", sectionId: null }),
      }),
    ]);
    const after = Actions.undone(later, done);
    expect(after.project.get("p2")?.deletedAt).not.toBeNull();
    expect(after.task.get("theirs")?.deletedAt).not.toBeNull();
  });

  it("brings back a deleted tree with one command", () => {
    const { state, done } = Actions.act(Actions.home(), [
      Actions.trash("project", "p1"),
    ]);
    expect(Undoing.commandsFor(state, done, CONTEXT)).toMatchObject([
      { type: "restore", kind: "project", entityId: "p1" },
    ]);
  });

  it("leaves a project that came back with a task when something else is in it now", () => {
    const start = Sample.applyAll(Actions.home(), [
      Sample.put({
        kind: "task",
        value: Sample.task({ id: "b1", projectId: "p1", sectionId: "s1" }),
      }),
      Actions.trash("project", "p1"),
    ]);
    const restore = (entityId: string): Command => ({
      id: Sample.nextId(),
      type: "restore",
      at: T2,
      kind: "task",
      entityId,
    });
    const { state, done } = Actions.act(start, [restore("a1")]);
    const after = Actions.undone(Sample.applyAll(state, [restore("b1")]), done);
    expect(after.task.get("a1")?.deletedAt).not.toBeNull();
    expect(after.task.get("b1")?.deletedAt).toBeNull();
    expect(after.project.get("p1")?.deletedAt).toBeNull();
  });

  it("keeps a tree together in the trash when it takes back a restore", () => {
    const start = Actions.home();
    const deleted = Actions.act(start, [Actions.trash("task", "t1")]);
    const restored = Actions.act(deleted.state, [
      {
        id: Sample.nextId(),
        type: "restore",
        at: T2,
        kind: "task",
        entityId: "a1",
      },
    ]);
    const again = Actions.undone(restored.state, restored.done);
    expect(Actions.live(Actions.undone(again, deleted.done))).toStrictEqual(
      Actions.live(start),
    );
  });

  it("takes sub-tasks others added along when it takes back a move", () => {
    const { state, done } = Actions.act(Actions.home(), [
      Actions.edit("t1", { projectId: "inbox", sectionId: null }),
    ]);
    expect(state.task.get("a1")).toMatchObject({ projectId: "inbox" });
    const later = Sample.applyAll(state, [
      Sample.put({
        kind: "task",
        value: Sample.task({ id: "new", projectId: "inbox", parentId: "t1" }),
      }),
    ]);
    expect(Actions.undone(later, done).task.get("new")).toMatchObject({
      projectId: "p1",
      sectionId: "s1",
      parentId: "t1",
    });
  });

  it("keeps a setting that changed since it was made", () => {
    const setting = (value: string): Command =>
      Sample.put({
        kind: "setting",
        value: {
          id: "theme",
          value,
          createdAt: T1,
          updatedAt: T1,
          deletedAt: null,
        },
      });
    const { state, done } = Actions.act(Actions.home(), [setting("dark")]);
    expect(Actions.undone(state, done).setting.has("theme")).toBe(false);
    const later = Sample.applyAll(state, [setting("light")]);
    expect(Undoing.commandsFor(later, done, CONTEXT)).toStrictEqual([]);
  });

  it("does not bring back what someone removed for good", () => {
    const { state, done } = Actions.act(Actions.home(), [
      Actions.trash("task", "a1"),
    ]);
    const later = Sample.applyAll(state, [
      { id: Sample.nextId(), type: "purge", kind: "task", entityId: "a1" },
    ]);
    expect(Undoing.commandsFor(later, done, CONTEXT)).toStrictEqual([]);
  });
});

describe("restoring from a place that is in the trash", () => {
  it("takes a task out of its trashed parent", () => {
    const state = Sample.applyAll(Actions.home(), [
      Actions.trash("task", "t1"),
      {
        id: Sample.nextId(),
        type: "restore",
        at: T2,
        kind: "task",
        entityId: "a1",
      },
    ]);
    expect(state.task.get("a1")).toMatchObject({
      deletedAt: null,
      parentId: null,
      sectionId: "s1",
    });
  });

  it("brings back the project of a task, and only that task", () => {
    const state = Sample.applyAll(Actions.home(), [
      Sample.put({
        kind: "section",
        value: Sample.section({ id: "s2", projectId: "p1" }),
      }),
      Actions.trash("project", "p1"),
      {
        id: Sample.nextId(),
        type: "restore",
        at: T2,
        kind: "task",
        entityId: "t1",
      },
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
