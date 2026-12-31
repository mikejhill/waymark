/** @file Tests for applying commands: edits, trash, completion, recurrence, validation, and undo. */

import type { DisplaySettings } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  CommandRunner,
  CommandError,
  Commands,
  type Command,
  type WorkspaceState,
} from "../src/index.ts";
import { T1, T2, Sample } from "./fixtures.ts";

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

/** Runs commands that should be turned down. */
class Rejections {
  /** The code a command is rejected with, or null when it is applied. */
  static codeOf(state: WorkspaceState, command: Command): string | null {
    try {
      CommandRunner.applyTo(state, command);
      return null;
    } catch (error: unknown) {
      if (error instanceof CommandError) {
        return error.code;
      }
      throw error;
    }
  }
}

describe("put and update", () => {
  it("creates a task and reports the change", () => {
    const result = CommandRunner.applyTo(
      Sample.seeded(),
      Sample.put({ kind: "task", value: Sample.task() }),
    );
    expect(result.state.task.get("t1")?.title).toBe("Task");
    expect(result.changes).toHaveLength(1);
  });

  it("updates only the fields given and stamps the time", () => {
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "task", value: Sample.task({ priority: 2 }) }),
    ]);
    const result = CommandRunner.applyTo(state, {
      id: Sample.nextId(),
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
    expect(
      Rejections.codeOf(Sample.seeded(), {
        id: Sample.nextId(),
        type: "update",
        at: T1,
        target: { kind: "label", id: "x", changes: {} },
      }),
    ).toBe("notFound");
  });
});

describe("trash", () => {
  const withTree = (): WorkspaceState =>
    Sample.applyAll(Sample.seeded(), [
      Sample.put({
        kind: "task",
        value: Sample.task({ id: "parent", projectId: "p1", sectionId: "s1" }),
      }),
      Sample.put({
        kind: "task",
        value: Sample.task({
          id: "child",
          projectId: "p1",
          parentId: "parent",
        }),
      }),
      Sample.put({
        kind: "task",
        value: Sample.task({
          id: "grandchild",
          projectId: "p1",
          parentId: "child",
        }),
      }),
    ]);

  it("trashes a task with its sub-tasks", () => {
    const state = Sample.applyAll(withTree(), [
      {
        id: Sample.nextId(),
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
    const state = Sample.applyAll(withTree(), [
      {
        id: Sample.nextId(),
        type: "delete",
        at: T1,
        kind: "task",
        entityId: "grandchild",
      },
      {
        id: Sample.nextId(),
        type: "delete",
        at: T2,
        kind: "task",
        entityId: "parent",
      },
      {
        id: Sample.nextId(),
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
    const result = CommandRunner.applyTo(withTree(), {
      id: Sample.nextId(),
      type: "restore",
      at: T1,
      kind: "task",
      entityId: "parent",
    });
    expect(result.changes).toStrictEqual([]);
  });

  it("trashes a project with its sub-projects, sections, and tasks", () => {
    const state = Sample.applyAll(withTree(), [
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "p2", name: "Garden", parentId: "p1" }),
      }),
      {
        id: Sample.nextId(),
        type: "delete",
        at: T1,
        kind: "project",
        entityId: "p1",
      },
    ]);
    expect(state.project.get("p2")?.deletedAt).toBe(T1);
    expect(state.section.get("s1")?.deletedAt).toBe(T1);
    expect(state.task.get("grandchild")?.deletedAt).toBe(T1);
    expect(state.project.get("inbox")?.deletedAt).toBeNull();
  });

  it("trashes a section with its tasks, and labels and views on their own", () => {
    const state = Sample.applyAll(withTree(), [
      Sample.put({ kind: "label", value: Sample.label() }),
      {
        id: Sample.nextId(),
        type: "delete",
        at: T1,
        kind: "section",
        entityId: "s1",
      },
      {
        id: Sample.nextId(),
        type: "delete",
        at: T1,
        kind: "label",
        entityId: "l1",
      },
    ]);
    expect(state.task.get("parent")?.deletedAt).toBe(T1);
    expect(state.task.get("child")?.deletedAt).toBeNull();
    expect(state.label.get("l1")?.deletedAt).toBe(T1);
  });

  it("purges permanently, with dependents", () => {
    const state = Sample.applyAll(withTree(), [
      { id: Sample.nextId(), type: "purge", kind: "project", entityId: "p1" },
    ]);
    expect(state.task.size).toBe(0);
    expect(state.section.size).toBe(0);
    expect(state.project.has("p1")).toBe(false);
  });

  it("refuses to trash or purge the Inbox", () => {
    expect(
      Rejections.codeOf(Sample.seeded(), {
        id: Sample.nextId(),
        type: "delete",
        at: T1,
        kind: "project",
        entityId: "inbox",
      }),
    ).toBe("forbidden");
    expect(
      Rejections.codeOf(Sample.seeded(), {
        id: Sample.nextId(),
        type: "purge",
        kind: "project",
        entityId: "inbox",
      }),
    ).toBe("forbidden");
  });
});

describe("completion", () => {
  it("completes a task and its open sub-tasks", () => {
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "task", value: Sample.task({ id: "parent" }) }),
      Sample.put({
        kind: "task",
        value: Sample.task({ id: "child", parentId: "parent" }),
      }),
      {
        id: Sample.nextId(),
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
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "task", value: Sample.task({ due: daily }) }),
      {
        id: Sample.nextId(),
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

  it.each([
    ["schedule", "2026-12-14", "2026-12-15"],
    ["schedule", "2026-12-01", "2026-12-11"],
    ["completion", "2026-12-14", "2026-12-17"],
    ["completion", "2026-12-09", "2026-12-12"],
  ] as const)(
    "goes on from the earlier day it was done, by %s from %s to %s",
    (basis, on, next) => {
      const due = {
        ...daily,
        date: "2026-12-08",
        recurrence: {
          ...daily.recurrence,
          basis,
          interval: basis === "completion" ? 3 : 1,
          anchor: "2026-12-08",
        },
      };
      const planned = basis === "schedule" && on === "2026-12-01";
      const state = Sample.applyAll(Sample.seeded(), [
        Sample.put({
          kind: "task",
          value: Sample.task({
            due: planned ? { ...due, date: "2026-12-10" } : due,
          }),
        }),
        {
          id: Sample.nextId(),
          type: "complete",
          at: T1,
          taskId: "t1",
          today: "2026-12-17",
          on,
        },
      ]);
      expect(state.task.get("t1")).toMatchObject({
        completedAt: null,
        completionCount: 1,
        updatedAt: T1,
        due: { date: next, time: "09:00" },
      });
    },
  );

  it("is done on the earlier day that is said, with its sub-tasks", () => {
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "task", value: Sample.task() }),
      Sample.put({
        kind: "task",
        value: Sample.task({ id: "child", parentId: "t1" }),
      }),
      {
        id: Sample.nextId(),
        type: "complete",
        at: T1,
        taskId: "t1",
        today: "2026-12-17",
        on: "2026-12-14",
      },
    ]);
    for (const id of ["t1", "child"]) {
      const task = state.task.get(id);
      expect(task?.completedAt?.slice(0, 10)).toBe("2026-12-14");
      expect(task?.updatedAt).toBe(T1);
    }
  });

  it.each([
    ["skipped", "2024-04-03T00:30:00.000Z", "2024-03-30T14:00:00.000Z"],
    ["kept", "2024-04-02T15:15:00.000Z", "2024-03-30T16:15:00.000Z"],
  ])(
    "stays on the day that is said when the clocks skip a time of it: %s",
    (_, at, doneAt) => {
      const zone = Sample.put({
        kind: "setting",
        value: {
          id: "timeZone",
          value: "America/Nuuk",
          createdAt: T1,
          updatedAt: T1,
          deletedAt: null,
        },
      });
      const state = Sample.applyAll(Sample.seeded(), [
        zone,
        Sample.put({ kind: "task", value: Sample.task() }),
        {
          id: Sample.nextId(),
          type: "complete",
          at,
          taskId: "t1",
          today: "2024-04-02",
          on: "2024-03-30",
        },
      ]);
      expect(state.task.get("t1")?.completedAt).toBe(doneAt);
    },
  );

  it("cannot be done on a day to come", () => {
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "task", value: Sample.task({ due: daily }) }),
    ]);
    expect(
      Rejections.codeOf(state, {
        id: Sample.nextId(),
        type: "complete",
        at: T1,
        taskId: "t1",
        today: "2026-12-17",
        on: "2026-12-18",
      }),
    ).toBe("invalid");
  });

  it("advances a repeat once when two devices complete the same occurrence", () => {
    const complete = (): Command => ({
      id: Sample.nextId(),
      type: "complete",
      at: T1,
      taskId: "t1",
      today: "2026-12-17",
      occurrence: "2026-12-17T09:00/0",
    });
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "task", value: Sample.task({ due: daily }) }),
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
      id: Sample.nextId(),
      type: "complete",
      at: T1,
      taskId: "t1",
      today: "2026-12-17",
      occurrence: "2026-12-18T09:00/0",
    });
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "task", value: Sample.task({ due: early }) }),
      complete(),
      complete(),
    ]);
    expect(state.task.get("t1")).toMatchObject({
      completionCount: 1,
      due: { date: "2026-12-18" },
    });
  });

  it("does not complete a task that stopped repeating since the device saw it", () => {
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({
        kind: "task",
        value: Sample.task({
          due: { ...daily, recurrence: null, text: "dec 17" },
        }),
      }),
      {
        id: Sample.nextId(),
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
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "task", value: Sample.task({ due: long }) }),
      {
        id: Sample.nextId(),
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
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "task", value: Sample.task({ due: ending }) }),
      {
        id: Sample.nextId(),
        type: "complete",
        at: T1,
        taskId: "t1",
        today: "2026-12-17",
      },
    ]);
    expect(state.task.get("t1")?.completedAt).toBe(T1);
  });

  it("completes a recurring task forever", () => {
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "task", value: Sample.task({ due: daily }) }),
      { id: Sample.nextId(), type: "completeForever", at: T1, taskId: "t1" },
    ]);
    expect(state.task.get("t1")?.completedAt).toBe(T1);
  });

  it("does nothing when completing a completed task", () => {
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "task", value: Sample.task({ completedAt: T1 }) }),
    ]);
    expect(
      CommandRunner.applyTo(state, {
        id: Sample.nextId(),
        type: "complete",
        at: T2,
        taskId: "t1",
        today: "2026-12-17",
      }).changes,
    ).toStrictEqual([]);
  });

  it("refuses to complete a task without a checkbox", () => {
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "task", value: Sample.task({ uncompletable: true }) }),
    ]);
    expect(
      Rejections.codeOf(state, {
        id: Sample.nextId(),
        type: "complete",
        at: T1,
        taskId: "t1",
        today: "2026-12-17",
      }),
    ).toBe("invalid");
  });

  it("reopens a task and its completed ancestors", () => {
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "task", value: Sample.task({ id: "parent" }) }),
      Sample.put({
        kind: "task",
        value: Sample.task({ id: "child", parentId: "parent" }),
      }),
      {
        id: Sample.nextId(),
        type: "complete",
        at: T1,
        taskId: "parent",
        today: "2026-12-17",
      },
      { id: Sample.nextId(), type: "uncomplete", at: T2, taskId: "child" },
    ]);
    expect(state.task.get("parent")?.completedAt).toBeNull();
    expect(state.task.get("child")?.completedAt).toBeNull();
  });
});

describe("validation", () => {
  it.each([
    [
      "a task in a missing project",
      Sample.put({ kind: "task", value: Sample.task({ projectId: "nope" }) }),
    ],
    [
      "a task in a section of another project",
      Sample.put({ kind: "task", value: Sample.task({ sectionId: "s1" }) }),
    ],
    [
      "a task in a missing section",
      Sample.put({ kind: "task", value: Sample.task({ sectionId: "nope" }) }),
    ],
    [
      "a sub-task of a missing parent",
      Sample.put({ kind: "task", value: Sample.task({ parentId: "nope" }) }),
    ],
    [
      "a sub-task of itself",
      Sample.put({ kind: "task", value: Sample.task({ parentId: "t1" }) }),
    ],
    [
      "a section in a missing project",
      Sample.put({
        kind: "section",
        value: Sample.section({ projectId: "nope" }),
      }),
    ],
    [
      "a project in a missing project",
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "p2", parentId: "nope" }),
      }),
    ],
    [
      "a second Inbox",
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "p2", name: "Inbox", isInbox: true }),
      }),
    ],
    [
      "a renamed Inbox",
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "inbox", name: "Mailbox", isInbox: true }),
      }),
    ],
    [
      "a nested Inbox",
      Sample.put({
        kind: "project",
        value: Sample.project({
          id: "inbox",
          name: "Inbox",
          isInbox: true,
          parentId: "p1",
        }),
      }),
    ],
  ])("rejects %s", (_name, command) => {
    expect(Rejections.codeOf(Sample.seeded(), command)).toBe("invalid");
  });

  it("rejects a sub-task in a different project from its parent", () => {
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({
        kind: "task",
        value: Sample.task({ id: "parent", projectId: "p1" }),
      }),
    ]);
    expect(
      Rejections.codeOf(
        state,
        Sample.put({
          kind: "task",
          value: Sample.task({ parentId: "parent" }),
        }),
      ),
    ).toBe("invalid");
  });

  it("limits sub-task depth", () => {
    const chain = ["a", "b", "c", "d", "e"].map((id, index, ids) =>
      Sample.put({
        kind: "task",
        value: Sample.task({
          id,
          parentId: index === 0 ? null : (ids[index - 1] ?? null),
        }),
      }),
    );
    const state = Sample.applyAll(Sample.seeded(), chain);
    expect(
      Rejections.codeOf(
        state,
        Sample.put({
          kind: "task",
          value: Sample.task({ id: "f", parentId: "e" }),
        }),
      ),
    ).toBe("invalid");
  });

  it("rejects duplicate label names, ignoring case and trashed labels", () => {
    const state = Sample.applyAll(Sample.seeded(), [
      Sample.put({ kind: "label", value: Sample.label() }),
    ]);
    expect(
      Rejections.codeOf(
        state,
        Sample.put({
          kind: "label",
          value: Sample.label({ id: "l2", name: "Bills" }),
        }),
      ),
    ).toBe("invalid");
    const trashed = Sample.applyAll(state, [
      {
        id: Sample.nextId(),
        type: "delete",
        at: T1,
        kind: "label",
        entityId: "l1",
      },
    ]);
    expect(() =>
      CommandRunner.applyTo(
        trashed,
        Sample.put({
          kind: "label",
          value: Sample.label({ id: "l2", name: "Bills" }),
        }),
      ),
    ).not.toThrow();
  });

  it("rejects removing the Inbox by replacing it", () => {
    expect(
      Rejections.codeOf(
        Sample.seeded(),
        Sample.put({
          kind: "project",
          value: Sample.project({ id: "inbox", name: "Inbox" }),
        }),
      ),
    ).toBe("forbidden");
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
      CommandRunner.applyTo(
        Sample.seeded(),
        Sample.put({ kind: "view", value: view }),
      ).state.view.size,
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
    const state = CommandRunner.applyTo(
      Sample.seeded(),
      Sample.put({ kind: "display", value: display }),
    ).state;
    expect(state.display.get("project/p1")?.grouping).toBe("label");
    expect(
      Commands.decode({
        id: "c",
        type: "put",
        target: { kind: "display", value: { ...display, id: "../etc" } },
      }).ok,
    ).toBe(false);
  });
});

describe("decoding", () => {
  it("accepts a valid command", () => {
    const decoded = Commands.decode({
      id: "c1",
      type: "complete",
      at: T1,
      taskId: "t1",
      today: "2026-12-17",
    });
    expect(decoded.ok).toBe(true);
  });

  it("names the first invalid field", () => {
    const decoded = Commands.decode({
      id: "c1",
      type: "put",
      target: { kind: "task", value: { ...Sample.task(), priority: 9 } },
    });
    expect(decoded).toMatchObject({ ok: false });
    expect(decoded.ok ? "" : decoded.error).toMatch(/^target\.value\.priority/);
  });

  it("says in words what is wrong with it", () => {
    expect(
      Commands.decode({
        id: "c1",
        type: "put",
        target: { kind: "task", value: { ...Sample.task(), title: 5 } },
      }),
    ).toStrictEqual({
      ok: false,
      error:
        "target.value.title: Invalid input: expected string, received number",
    });
  });

  it("rejects unknown command types", () => {
    expect(Commands.decode({ id: "c1", type: "explode" }).ok).toBe(false);
    expect(Commands.decode("nonsense")).toMatchObject({
      ok: false,
      error: expect.stringMatching(/^command/) as unknown,
    });
  });
});
