/** @file Tests for applying commands: edits, trash, completion, recurrence, validation, and undo. */

import type { DisplaySettings } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  applyCommand,
  CommandError,
  decodeCommand,
  type Command,
  type WorkspaceState,
} from "../src/index.ts";
import {
  T1,
  T2,
  applyAll,
  label,
  nextId,
  project,
  put,
  section,
  seeded,
  task,
} from "./fixtures.ts";

const daily = {
  date: "2026-12-17",
  time: "09:00",
  recurrence: {
    basis: "schedule" as const,
    frequency: "day" as const,
    interval: 1,
    weekdays: [],
    monthDays: [],
    nthWeekday: null,
    month: null,
    anchor: "2026-12-17",
    until: null,
  },
  text: "every day at 9am",
};

/** Expect a command to be rejected with a code. */
function expectRejected(
  state: WorkspaceState,
  command: Command,
  code: string,
): void {
  try {
    applyCommand(state, command);
    expect.unreachable("command was applied");
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(CommandError);
    expect(error instanceof CommandError ? error.code : "").toBe(code);
  }
}

describe("put and update", () => {
  it("creates a task and reports the change", () => {
    const result = applyCommand(seeded(), put({ kind: "task", value: task() }));
    expect(result.state.task.get("t1")?.title).toBe("Task");
    expect(result.changes).toHaveLength(1);
  });

  it("updates only the fields given and stamps the time", () => {
    const state = applyAll(seeded(), [
      put({ kind: "task", value: task({ priority: 2 }) }),
    ]);
    const result = applyCommand(state, {
      id: nextId(),
      type: "update",
      at: T1,
      target: {
        kind: "task",
        id: "t1",
        changes: { title: "Renamed", priority: undefined },
      },
    });
    expect(result.state.task.get("t1")).toMatchObject({
      title: "Renamed",
      priority: 2,
      updatedAt: T1,
    });
  });

  it("rejects updates to missing entities", () => {
    expectRejected(
      seeded(),
      {
        id: nextId(),
        type: "update",
        at: T1,
        target: { kind: "label", id: "x", changes: {} },
      },
      "notFound",
    );
  });
});

describe("trash", () => {
  const withTree = (): WorkspaceState =>
    applyAll(seeded(), [
      put({
        kind: "task",
        value: task({ id: "parent", projectId: "p1", sectionId: "s1" }),
      }),
      put({
        kind: "task",
        value: task({ id: "child", projectId: "p1", parentId: "parent" }),
      }),
      put({
        kind: "task",
        value: task({ id: "grandchild", projectId: "p1", parentId: "child" }),
      }),
    ]);

  it("trashes a task with its sub-tasks", () => {
    const state = applyAll(withTree(), [
      {
        id: nextId(),
        type: "delete",
        at: T1,
        kind: "task",
        entityId: "parent",
      },
    ]);
    expect([...state.task.values()].map((t) => t.deletedAt)).toStrictEqual([
      T1,
      T1,
      T1,
    ]);
  });

  it("restores only what was trashed together", () => {
    const state = applyAll(withTree(), [
      {
        id: nextId(),
        type: "delete",
        at: T1,
        kind: "task",
        entityId: "grandchild",
      },
      {
        id: nextId(),
        type: "delete",
        at: T2,
        kind: "task",
        entityId: "parent",
      },
      {
        id: nextId(),
        type: "restore",
        at: T2,
        kind: "task",
        entityId: "parent",
      },
    ]);
    expect(state.task.get("parent")?.deletedAt).toBeNull();
    expect(state.task.get("child")?.deletedAt).toBeNull();
    expect(state.task.get("grandchild")?.deletedAt).toBe(T1);
  });

  it("ignores restoring something that is not in the trash", () => {
    const result = applyCommand(withTree(), {
      id: nextId(),
      type: "restore",
      at: T1,
      kind: "task",
      entityId: "parent",
    });
    expect(result.changes).toStrictEqual([]);
  });

  it("trashes a project with its sub-projects, sections, and tasks", () => {
    const state = applyAll(withTree(), [
      put({
        kind: "project",
        value: project({ id: "p2", name: "Garden", parentId: "p1" }),
      }),
      { id: nextId(), type: "delete", at: T1, kind: "project", entityId: "p1" },
    ]);
    expect(state.project.get("p2")?.deletedAt).toBe(T1);
    expect(state.section.get("s1")?.deletedAt).toBe(T1);
    expect(state.task.get("grandchild")?.deletedAt).toBe(T1);
    expect(state.project.get("inbox")?.deletedAt).toBeNull();
  });

  it("trashes a section with its tasks, and labels and views on their own", () => {
    const state = applyAll(withTree(), [
      put({ kind: "label", value: label() }),
      { id: nextId(), type: "delete", at: T1, kind: "section", entityId: "s1" },
      { id: nextId(), type: "delete", at: T1, kind: "label", entityId: "l1" },
    ]);
    expect(state.task.get("parent")?.deletedAt).toBe(T1);
    expect(state.task.get("child")?.deletedAt).toBeNull();
    expect(state.label.get("l1")?.deletedAt).toBe(T1);
  });

  it("purges permanently, with dependents", () => {
    const state = applyAll(withTree(), [
      { id: nextId(), type: "purge", kind: "project", entityId: "p1" },
    ]);
    expect(state.task.size).toBe(0);
    expect(state.section.size).toBe(0);
    expect(state.project.has("p1")).toBe(false);
  });

  it("refuses to trash or purge the Inbox", () => {
    expectRejected(
      seeded(),
      {
        id: nextId(),
        type: "delete",
        at: T1,
        kind: "project",
        entityId: "inbox",
      },
      "forbidden",
    );
    expectRejected(
      seeded(),
      { id: nextId(), type: "purge", kind: "project", entityId: "inbox" },
      "forbidden",
    );
  });
});

describe("completion", () => {
  it("completes a task and its open sub-tasks", () => {
    const state = applyAll(seeded(), [
      put({ kind: "task", value: task({ id: "parent" }) }),
      put({ kind: "task", value: task({ id: "child", parentId: "parent" }) }),
      {
        id: nextId(),
        type: "complete",
        at: T1,
        taskId: "parent",
        today: "2026-12-17",
      },
    ]);
    expect(state.task.get("child")).toMatchObject({
      completedAt: T1,
      completionCount: 1,
    });
  });

  it("advances a recurring task instead of completing it", () => {
    const state = applyAll(seeded(), [
      put({ kind: "task", value: task({ due: daily }) }),
      {
        id: nextId(),
        type: "complete",
        at: T1,
        taskId: "t1",
        today: "2026-12-17",
      },
    ]);
    expect(state.task.get("t1")).toMatchObject({
      completedAt: null,
      completionCount: 1,
      due: {
        date: "2026-12-18",
        time: "09:00",
        text: "every day at 9am starting dec 18 2026",
      },
    });
  });

  it("advances a repeat once when two devices complete the same occurrence", () => {
    const complete = (): Command => ({
      id: nextId(),
      type: "complete",
      at: T1,
      taskId: "t1",
      today: "2026-12-17",
      occurrence: "2026-12-17T09:00/0",
    });
    const state = applyAll(seeded(), [
      put({ kind: "task", value: task({ due: daily }) }),
      complete(),
      complete(),
    ]);
    expect(state.task.get("t1")).toMatchObject({
      completionCount: 1,
      due: { date: "2026-12-18" },
    });
  });

  it("advances a repeat completed early once when two devices complete it", () => {
    const early = {
      ...daily,
      date: "2026-12-18",
      recurrence: { ...daily.recurrence, basis: "completion" as const },
    };
    const complete = (): Command => ({
      id: nextId(),
      type: "complete",
      at: T1,
      taskId: "t1",
      today: "2026-12-17",
      occurrence: "2026-12-18T09:00/0",
    });
    const state = applyAll(seeded(), [
      put({ kind: "task", value: task({ due: early }) }),
      complete(),
      complete(),
    ]);
    expect(state.task.get("t1")).toMatchObject({
      completionCount: 1,
      due: { date: "2026-12-18" },
    });
  });

  it("does not complete a task that stopped repeating since the device saw it", () => {
    const state = applyAll(seeded(), [
      put({
        kind: "task",
        value: task({ due: { ...daily, recurrence: null, text: "dec 17" } }),
      }),
      {
        id: nextId(),
        type: "complete",
        at: T1,
        taskId: "t1",
        today: "2026-12-17",
        occurrence: "2026-12-17T09:00/0",
      },
    ]);
    expect(state.task.get("t1")?.completedAt).toBeNull();
  });

  it("keeps a long generated repeat text", () => {
    const long = {
      ...daily,
      recurrence: {
        ...daily.recurrence,
        frequency: "month" as const,
        interval: 2,
        monthDays: Array.from({ length: 31 }, (_, day) => day + 1),
      },
    };
    const state = applyAll(seeded(), [
      put({ kind: "task", value: task({ due: long }) }),
      {
        id: nextId(),
        type: "complete",
        at: T1,
        taskId: "t1",
        today: "2026-12-17",
      },
    ]);
    const due = state.task.get("t1")?.due;
    expect(due?.date).toBe("2026-12-18");
    expect(due?.text.length).toBeGreaterThan(200);
  });

  it("completes a recurring task whose rule has ended", () => {
    const ending = {
      ...daily,
      recurrence: { ...daily.recurrence, until: "2026-12-17" },
    };
    const state = applyAll(seeded(), [
      put({ kind: "task", value: task({ due: ending }) }),
      {
        id: nextId(),
        type: "complete",
        at: T1,
        taskId: "t1",
        today: "2026-12-17",
      },
    ]);
    expect(state.task.get("t1")?.completedAt).toBe(T1);
  });

  it("completes a recurring task forever", () => {
    const state = applyAll(seeded(), [
      put({ kind: "task", value: task({ due: daily }) }),
      { id: nextId(), type: "completeForever", at: T1, taskId: "t1" },
    ]);
    expect(state.task.get("t1")?.completedAt).toBe(T1);
  });

  it("does nothing when completing a completed task", () => {
    const state = applyAll(seeded(), [
      put({ kind: "task", value: task({ completedAt: T1 }) }),
    ]);
    expect(
      applyCommand(state, {
        id: nextId(),
        type: "complete",
        at: T2,
        taskId: "t1",
        today: "2026-12-17",
      }).changes,
    ).toStrictEqual([]);
  });

  it("refuses to complete a task without a checkbox", () => {
    const state = applyAll(seeded(), [
      put({ kind: "task", value: task({ uncompletable: true }) }),
    ]);
    expectRejected(
      state,
      {
        id: nextId(),
        type: "complete",
        at: T1,
        taskId: "t1",
        today: "2026-12-17",
      },
      "invalid",
    );
  });

  it("reopens a task and its completed ancestors", () => {
    const state = applyAll(seeded(), [
      put({ kind: "task", value: task({ id: "parent" }) }),
      put({ kind: "task", value: task({ id: "child", parentId: "parent" }) }),
      {
        id: nextId(),
        type: "complete",
        at: T1,
        taskId: "parent",
        today: "2026-12-17",
      },
      { id: nextId(), type: "uncomplete", at: T2, taskId: "child" },
    ]);
    expect(state.task.get("parent")?.completedAt).toBeNull();
    expect(state.task.get("child")?.completedAt).toBeNull();
  });
});

describe("validation", () => {
  it.each([
    [
      "a task in a missing project",
      put({ kind: "task", value: task({ projectId: "nope" }) }),
    ],
    [
      "a task in a section of another project",
      put({ kind: "task", value: task({ sectionId: "s1" }) }),
    ],
    [
      "a task in a missing section",
      put({ kind: "task", value: task({ sectionId: "nope" }) }),
    ],
    [
      "a sub-task of a missing parent",
      put({ kind: "task", value: task({ parentId: "nope" }) }),
    ],
    [
      "a sub-task of itself",
      put({ kind: "task", value: task({ parentId: "t1" }) }),
    ],
    [
      "a section in a missing project",
      put({ kind: "section", value: section({ projectId: "nope" }) }),
    ],
    [
      "a project in a missing project",
      put({ kind: "project", value: project({ id: "p2", parentId: "nope" }) }),
    ],
    [
      "a second Inbox",
      put({
        kind: "project",
        value: project({ id: "p2", name: "Inbox", isInbox: true }),
      }),
    ],
    [
      "a renamed Inbox",
      put({
        kind: "project",
        value: project({ id: "inbox", name: "Mailbox", isInbox: true }),
      }),
    ],
    [
      "a nested Inbox",
      put({
        kind: "project",
        value: project({
          id: "inbox",
          name: "Inbox",
          isInbox: true,
          parentId: "p1",
        }),
      }),
    ],
  ])("rejects %s", (_name, command) => {
    expectRejected(seeded(), command, "invalid");
  });

  it("rejects a sub-task in a different project from its parent", () => {
    const state = applyAll(seeded(), [
      put({ kind: "task", value: task({ id: "parent", projectId: "p1" }) }),
    ]);
    expectRejected(
      state,
      put({ kind: "task", value: task({ parentId: "parent" }) }),
      "invalid",
    );
  });

  it("limits sub-task depth", () => {
    const chain = ["a", "b", "c", "d", "e"].map((id, index, ids) =>
      put({
        kind: "task",
        value: task({
          id,
          parentId: index === 0 ? null : (ids[index - 1] ?? null),
        }),
      }),
    );
    const state = applyAll(seeded(), chain);
    expectRejected(
      state,
      put({ kind: "task", value: task({ id: "f", parentId: "e" }) }),
      "invalid",
    );
  });

  it("rejects duplicate label names, ignoring case and trashed labels", () => {
    const state = applyAll(seeded(), [put({ kind: "label", value: label() })]);
    expectRejected(
      state,
      put({ kind: "label", value: label({ id: "l2", name: "Bills" }) }),
      "invalid",
    );
    const trashed = applyAll(state, [
      { id: nextId(), type: "delete", at: T1, kind: "label", entityId: "l1" },
    ]);
    expect(() =>
      applyCommand(
        trashed,
        put({ kind: "label", value: label({ id: "l2", name: "Bills" }) }),
      ),
    ).not.toThrow();
  });

  it("rejects removing the Inbox by replacing it", () => {
    expectRejected(
      seeded(),
      put({ kind: "project", value: project({ id: "inbox", name: "Inbox" }) }),
      "forbidden",
    );
  });

  it("accepts saved views", () => {
    const view = {
      id: "v1",
      name: "Bills",
      query: "@bills",
      color: "red",
      order: "V",
      favorite: true,
      createdAt: T1,
      updatedAt: T1,
      deletedAt: null,
    };
    expect(
      applyCommand(seeded(), put({ kind: "view", value: view })).state.view
        .size,
    ).toBe(1);
  });
  it("stores display options under the view's key and rejects bad keys", () => {
    const display: DisplaySettings = {
      id: "project/p1",
      grouping: "label",
      sorting: "name",
      descending: true,
      showCompleted: false,
      createdAt: T1,
      updatedAt: T1,
      deletedAt: null,
    };
    const state = applyCommand(
      seeded(),
      put({ kind: "display", value: display }),
    ).state;
    expect(state.display.get("project/p1")?.grouping).toBe("label");
    expect(
      decodeCommand({
        id: "c",
        type: "put",
        target: { kind: "display", value: { ...display, id: "../etc" } },
      }).ok,
    ).toBe(false);
  });
});

describe("decoding", () => {
  it("accepts a valid command", () => {
    const decoded = decodeCommand({
      id: "c1",
      type: "complete",
      at: T1,
      taskId: "t1",
      today: "2026-12-17",
    });
    expect(decoded.ok).toBe(true);
  });

  it("names the first invalid field", () => {
    const decoded = decodeCommand({
      id: "c1",
      type: "put",
      target: { kind: "task", value: { ...task(), priority: 9 } },
    });
    expect(decoded).toMatchObject({ ok: false });
    expect(decoded.ok ? "" : decoded.error).toMatch(/^target\.value\.priority/);
  });

  it("rejects unknown command types", () => {
    expect(decodeCommand({ id: "c1", type: "explode" }).ok).toBe(false);
    expect(decodeCommand("nonsense")).toMatchObject({
      ok: false,
      error: expect.stringMatching(/^command/) as unknown,
    });
  });
});
