/** @file Tests for account settings, reminders, and notifications in the sync model. */

import { describe, expect, it } from "vitest";

import {
  applyCommand,
  autoReminderOf,
  commandSchema,
  CommandError,
  timeZoneNameOf,
  timeZoneOf,
  withChange,
  type Command,
  type WorkspaceState,
} from "../src/index.js";
import { seeded, T0, T1, task } from "./fixtures.js";

/** A workspace with one setting. */
function withSetting(
  id: "timeZone" | "autoReminder",
  value: string,
): WorkspaceState {
  const entity = { id, value, createdAt: T0, updatedAt: T0, deletedAt: null };
  return withChange(seeded(), { kind: "setting", id, entity });
}

/** A command adding a notification about a task. */
function notify(taskId: string): Command {
  return {
    id: "n",
    type: "put",
    target: {
      kind: "notification",
      value: {
        id: "n1",
        createdAt: T0,
        updatedAt: T0,
        deletedAt: null,
        taskId,
        title: "Task",
        at: T0,
        readAt: null,
        snoozedUntil: null,
      },
    },
  };
}

describe("settings", () => {
  it("has defaults", () => {
    expect(autoReminderOf(seeded())).toBe(30);
    expect(timeZoneNameOf(seeded())).toBeNull();
    expect(timeZoneOf(seeded()).name).toBe("UTC");
  });

  it.each([
    ["off", null],
    ["0", 0],
    ["120", 120],
    ["soon", 30],
  ])("reads the automatic reminder %s", (value, minutes) => {
    expect(autoReminderOf(withSetting("autoReminder", value))).toBe(minutes);
  });

  it("falls back to UTC for a zone it does not know", () => {
    expect(timeZoneOf(withSetting("timeZone", "Asia/Tokyo")).name).toBe(
      "Asia/Tokyo",
    );
    expect(timeZoneOf(withSetting("timeZone", "Mars/Base")).name).toBe("UTC");
  });
});

describe("notifications", () => {
  it("goes away with its task", () => {
    let state = withChange(seeded(), {
      kind: "task",
      id: "t1",
      entity: task({ id: "t1" }),
    });
    state = applyCommand(state, notify("t1")).state;
    state = applyCommand(state, {
      id: "d",
      type: "delete",
      kind: "task",
      entityId: "t1",
      at: T1,
    }).state;
    expect(state.notification.get("n1")?.deletedAt).toBe(T1);
    state = applyCommand(state, {
      id: "p",
      type: "purge",
      kind: "task",
      entityId: "t1",
    }).state;
    expect(state.notification.size).toBe(0);
  });

  it("must be about a task that exists", () => {
    expect(() => applyCommand(seeded(), notify("nope"))).toThrow(CommandError);
  });
});

describe("reminders", () => {
  it("rejects a reminder date without a time", () => {
    const due = { date: "2026-12-18", recurrence: null, text: "" };
    const command = (time: string | null): unknown => ({
      id: "c",
      type: "put",
      target: {
        kind: "task",
        value: task({ reminders: [{ kind: "at", due: { ...due, time } }] }),
      },
    });
    expect(commandSchema.safeParse(command("09:00")).success).toBe(true);
    expect(commandSchema.safeParse(command(null)).success).toBe(false);
  });
});
