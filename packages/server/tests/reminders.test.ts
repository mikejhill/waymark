/** @file Tests for the reminder service: what notifies, when, and how often. */

import { TaskLineParser, type Notification, type Task } from "@waymark/core";
import { WorkspaceStates, type Command } from "@waymark/sync";
import { describe, expect, it, vi } from "vitest";

import { ReminderService } from "../src/reminders/index.ts";
import { harness, signedIn, type Harness } from "./harness.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

let counter = 0;

/** A harness with a signed-in owner in New York, where it is 4am on Thursday, December 17. */
class Desk {
  readonly h: Harness;
  readonly userId: string;

  private constructor(h: Harness) {
    this.h = h;
    this.userId = h.store.userIds()[0] ?? "";
  }

  /** Sign in, set the time zone, and run the first check. */
  static async open(): Promise<Desk> {
    const h = harness();
    await signedIn(h);
    const desk = new Desk(h);
    desk.set("timeZone", "America/New_York");
    h.reminders.check();
    return desk;
  }

  /** Apply one command. */
  apply(command: Command): void {
    const [result] = this.h.workspace.apply(this.userId, [command]);
    if (result?.status !== "applied") {
      throw new Error(result?.error ?? "No result");
    }
  }

  /** Fields every entity has. */
  #base(): { createdAt: string; updatedAt: string; deletedAt: null } {
    const at = this.h.clock.now().toISOString();
    return { createdAt: at, updatedAt: at, deletedAt: null };
  }

  /** Change a setting. */
  set(id: "timeZone" | "autoReminder", value: string): void {
    this.apply({
      id: `c${String(++counter)}`,
      type: "put",
      target: { kind: "setting", value: { ...this.#base(), id, value } },
    });
  }

  /** Add a task from a task line; returns its id. */
  add(line: string): string {
    const draft = TaskLineParser.parse(line, {
      today: { year: 2026, month: 12, day: 17 },
      nowMinutes: 240,
      dateOrder: "mdy",
      weekStart: 1,
      projects: [],
      sections: new Map(),
    });
    const id = `t${String(++counter)}`;
    const value: Task = {
      ...this.#base(),
      id,
      title: draft.title,
      description: "",
      projectId:
        WorkspaceStates.inboxOf(this.h.workspace.state(this.userId))?.id ?? "",
      sectionId: null,
      parentId: null,
      order: "V",
      priority: 4,
      labels: [],
      due: draft.due,
      deadline: null,
      durationMinutes: null,
      reminders: draft.reminders,
      uncompletable: false,
      completedAt: null,
      completionCount: 0,
      collapsed: false,
    };
    this.apply({
      id: `c${String(++counter)}`,
      type: "put",
      target: { kind: "task", value },
    });
    return id;
  }

  /** Change the only notification. */
  change(changes: { readAt?: string; snoozedUntil?: string }): void {
    this.apply({
      id: `c${String(++counter)}`,
      type: "update",
      at: this.h.clock.now().toISOString(),
      target: { kind: "notification", id: this.notes()[0]?.id ?? "", changes },
    });
  }

  /** Move the clock and check. */
  wait(ms: number): number {
    this.h.clock.advance(ms);
    return this.h.reminders.check();
  }

  /** Every notification. */
  notes(): Notification[] {
    return [...this.h.workspace.state(this.userId).notification.values()];
  }
}

describe("reminders coming due", () => {
  it("notifies once, at the automatic time before a timed task", async () => {
    const desk = await Desk.open();
    const taskId = desk.add("Call mom today at 9am");
    expect(desk.wait(4 * HOUR + 29 * MINUTE)).toBe(0);
    expect(desk.wait(MINUTE)).toBe(1);
    expect(desk.wait(MINUTE)).toBe(0);
    expect(desk.notes()).toMatchObject([
      { taskId, title: "Call mom", at: "2026-12-17T13:30:00.000Z" },
    ]);
    expect(desk.h.delivered).toStrictEqual(desk.notes());
  });

  it("uses the account's automatic reminder setting", async () => {
    const desk = await Desk.open();
    desk.set("autoReminder", "0");
    desk.add("Call mom today at 9am");
    expect(desk.wait(4 * HOUR + 59 * MINUTE)).toBe(0);
    expect(desk.wait(MINUTE)).toBe(1);
  });

  it("stays quiet when automatic reminders are off", async () => {
    const desk = await Desk.open();
    desk.set("autoReminder", "off");
    desk.add("Call mom today at 9am");
    expect(desk.wait(6 * HOUR)).toBe(0);
  });

  it("notifies for each time a repeating reminder came due", async () => {
    const desk = await Desk.open();
    desk.add("Stretch !every 2 hours at 5am");
    expect(desk.wait(4 * HOUR)).toBe(2);
  });

  it("skips tasks that were completed or deleted", async () => {
    const desk = await Desk.open();
    const done = desk.add("Call mom today at 9am");
    const gone = desk.add("Call dad today at 9am");
    const at = desk.h.clock.now().toISOString();
    desk.apply({
      id: "done",
      type: "complete",
      taskId: done,
      at,
      today: "2026-12-17",
    });
    desk.apply({
      id: "gone",
      type: "delete",
      kind: "task",
      entityId: gone,
      at,
    });
    expect(desk.wait(6 * HOUR)).toBe(0);
  });

  it("catches up on a day of missed reminders, but not more", async () => {
    const desk = await Desk.open();
    desk.add("Water plants !every day at 9am");
    expect(desk.wait(10 * DAY)).toBe(1);
  });

  it("continues from the last check after a restart", async () => {
    const desk = await Desk.open();
    desk.add("Call mom today at 9am");
    const { store, workspace, clock } = desk.h;
    clock.advance(6 * HOUR);
    expect(
      new ReminderService(store, workspace, clock, () => undefined).check(),
    ).toBe(1);
  });
});

describe("snooze and cleanup", () => {
  it("brings a snoozed notification back unread when the snooze ends", async () => {
    const desk = await Desk.open();
    desk.add("Call mom today at 9am");
    desk.wait(5 * HOUR);
    const snoozedUntil = "2026-12-17T15:00:00.000Z";
    desk.change({ readAt: desk.h.clock.now().toISOString(), snoozedUntil });
    expect(desk.wait(30 * MINUTE)).toBe(0);
    expect(desk.wait(30 * MINUTE)).toBe(1);
    expect(desk.notes()).toMatchObject([
      { at: snoozedUntil, readAt: null, snoozedUntil: null },
    ]);
    expect(desk.h.delivered).toHaveLength(2);
  });

  it("does not bring it back once the task is done", async () => {
    const desk = await Desk.open();
    const taskId = desk.add("Call mom today at 9am");
    desk.wait(5 * HOUR);
    desk.change({ snoozedUntil: "2026-12-17T15:00:00.000Z" });
    const at = desk.h.clock.now().toISOString();
    desk.apply({
      id: "done",
      type: "complete",
      taskId,
      at,
      today: "2026-12-17",
    });
    expect(desk.wait(2 * HOUR)).toBe(0);
  });

  it("removes notifications after 30 days", async () => {
    const desk = await Desk.open();
    desk.add("Call mom today at 9am");
    desk.wait(5 * HOUR);
    expect(desk.h.reminders.removeOld()).toBe(0);
    desk.h.clock.advance(31 * DAY);
    expect(desk.h.reminders.removeOld()).toBe(1);
    expect(desk.notes()).toStrictEqual([]);
  });

  it("still notifies everyone else when one account cannot be read", async () => {
    const desk = await Desk.open();
    desk.add("Call mom today at 9am");
    desk.h.store.insertUser({
      id: "000",
      name: "Robin",
      passwordHash: "x",
      createdAt: desk.h.clock.now().toISOString(),
      rev: 0,
      owner: false,
    });
    desk.h.reminders.check();
    const read = desk.h.workspace.state.bind(desk.h.workspace);
    vi.spyOn(desk.h.workspace, "state").mockImplementation((userId) => {
      if (userId === "000") {
        throw new Error("Broken");
      }
      return read(userId);
    });
    desk.h.clock.advance(5 * HOUR);
    expect(() => desk.h.reminders.check()).toThrow("Could not check reminders");
    expect(desk.notes()).toHaveLength(1);
  });
});
