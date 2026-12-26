/** @file Tests for account settings, reminders, and notifications in the sync model. */

import { describe, expect, it } from "vitest";

import {
  CommandRunner,
  AccountSettings,
  Commands,
  CommandError,
  WorkspaceStates,
  type Command,
  type WorkspaceState,
} from "../src/index.ts";
import { Sample, T0, T1 } from "./fixtures.ts";

/** Makes workspaces with a setting or a notification. */
class Stored {
  /** A workspace with one setting. */
  static withSetting(
    id:
      | "timeZone"
      | "autoReminder"
      | "email"
      | "dailyPlan"
      | "dateFormat"
      | "datePattern",
    value: string,
  ): WorkspaceState {
    const entity = { id, value, createdAt: T0, updatedAt: T0, deletedAt: null };
    return WorkspaceStates.withChange(Sample.seeded(), {
      kind: "setting",
      id,
      entity,
    });
  }

  /** A command adding a notification about a task, or the daily plan. */
  static notify(taskId: string | null): Command {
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
}

describe("settings", () => {
  it("has defaults", () => {
    expect(new AccountSettings(Sample.seeded()).autoReminder()).toBe(30);
    expect(new AccountSettings(Sample.seeded()).timeZoneName()).toBeNull();
    expect(new AccountSettings(Sample.seeded()).timeZone().name).toBe("UTC");
  });

  it.each([
    ["off", null],
    ["0", 0],
    ["120", 120],
    ["soon", 30],
  ])("reads the automatic reminder %s", (value, minutes) => {
    expect(
      new AccountSettings(
        Stored.withSetting("autoReminder", value),
      ).autoReminder(),
    ).toBe(minutes);
  });

  it("has no daily plan or email until they are set", () => {
    expect(new AccountSettings(Sample.seeded()).dailyPlan()).toBeNull();
    expect(new AccountSettings(Sample.seeded()).email()).toBeNull();
    expect(
      new AccountSettings(Stored.withSetting("email", "")).email(),
    ).toBeNull();
    expect(
      new AccountSettings(
        Stored.withSetting("email", "mika@example.com"),
      ).email(),
    ).toBe("mika@example.com");
  });

  it.each([
    ["08:00", "08:00"],
    ["23:59", "23:59"],
    ["24:00", null],
    ["8am", null],
    ["", null],
  ])("reads the daily plan time %j", (value, time) => {
    expect(
      new AccountSettings(Stored.withSetting("dailyPlan", value)).dailyPlan(),
    ).toBe(time);
  });

  it("falls back to UTC for a zone it does not know", () => {
    expect(
      new AccountSettings(
        Stored.withSetting("timeZone", "Asia/Tokyo"),
      ).timeZone().name,
    ).toBe("Asia/Tokyo");
    expect(
      new AccountSettings(
        Stored.withSetting("timeZone", "Mars/Base"),
      ).timeZone().name,
    ).toBe("UTC");
  });

  it.each([
    ["dateFormat", "month-first", 0],
    ["dateFormat", "day-first", 1],
    ["dateFormat", "iso", 1],
    ["datePattern", "ddd d MMM yyyy", 1],
    ["datePattern", "ddd MMM d yyyy", 0],
  ] as const)("starts weeks for %s %s on day %i", (id, value, day) => {
    expect(new AccountSettings(Stored.withSetting(id, value)).weekStart()).toBe(
      day,
    );
  });

  it("starts weeks on Sunday when no date format is set", () => {
    expect(new AccountSettings(Sample.seeded()).weekStart()).toBe(0);
  });
});

describe("notifications", () => {
  it("can be about the day instead of a task", () => {
    const { state } = CommandRunner.applyTo(
      Sample.seeded(),
      Stored.notify(null),
    );
    expect(state.notification.get("n1")?.taskId).toBeNull();
  });

  it("goes away with its task", () => {
    let state = WorkspaceStates.withChange(Sample.seeded(), {
      kind: "task",
      id: "t1",
      entity: Sample.task({ id: "t1" }),
    });
    state = CommandRunner.applyTo(state, Stored.notify("t1")).state;
    state = CommandRunner.applyTo(state, {
      id: "d",
      type: "delete",
      kind: "task",
      entityId: "t1",
      at: T1,
    }).state;
    expect(state.notification.get("n1")?.deletedAt).toBe(T1);
    state = CommandRunner.applyTo(state, {
      id: "p",
      type: "purge",
      kind: "task",
      entityId: "t1",
    }).state;
    expect(state.notification.size).toBe(0);
  });

  it("must be about a task that exists", () => {
    expect(() =>
      CommandRunner.applyTo(Sample.seeded(), Stored.notify("nope")),
    ).toThrow(CommandError);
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
        value: Sample.task({
          reminders: [{ kind: "at", due: { ...due, time } }],
        }),
      },
    });
    expect(Commands.schema.safeParse(command("09:00")).success).toBe(true);
    expect(Commands.schema.safeParse(command(null)).success).toBe(false);
  });
});
