/** @file Tests for what a phone notifies of on its own, and for the answers it sends back. */

import { TaskLineParser, type Notification, type Task } from "@waymark/core";
import { WorkspaceStates, type Command } from "@waymark/sync";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PhoneNotice, PhoneNotices } from "../src/reminders/index.ts";
import { Harness, Ids } from "./harness.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A phone that is signed in, in New York, where it is 4am on Thursday, December 17. */
class Phone {
  readonly h: Harness;
  readonly #cookie: string;
  readonly #userId: string;

  private constructor(h: Harness, cookie: string) {
    this.h = h;
    this.#cookie = cookie;
    this.#userId = h.store.users.ids()[0] ?? "";
  }

  /** Sign in, set the time zone, and run the first check. */
  static async open(): Promise<Phone> {
    const h = Harness.open();
    const phone = new Phone(h, await h.signIn());
    phone.set("timeZone", "America/New_York");
    h.reminders.check();
    return phone;
  }

  /** Apply one command. */
  apply(command: Command): void {
    const [result] = this.h.workspace.apply(this.#userId, [command]);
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
  set(id: "timeZone" | "dailyPlan", value: string): void {
    this.apply({
      id: Ids.next(),
      type: "put",
      target: { kind: "setting", value: { ...this.#base(), id, value } },
    });
  }

  /** Add a task from a task line; returns its id. */
  add(line: string, uncompletable = false): string {
    const draft = TaskLineParser.parse(line, {
      today: { year: 2026, month: 12, day: 17 },
      nowMinutes: 240,
      dateOrder: "mdy",
      weekStart: 1,
      projects: [],
      sections: new Map(),
    });
    const inbox = WorkspaceStates.inboxOf(this.h.workspace.state(this.#userId));
    const value: Task = {
      ...this.#base(),
      id: Ids.next(),
      title: draft.title,
      description: "",
      projectId: inbox?.id ?? "",
      sectionId: null,
      parentId: null,
      order: "V",
      priority: 4,
      labels: [],
      due: draft.due,
      deadline: null,
      durationMinutes: null,
      reminders: draft.reminders,
      uncompletable,
      completedAt: null,
      completionCount: 0,
      collapsed: false,
    };
    this.apply({
      id: Ids.next(),
      type: "put",
      target: { kind: "task", value },
    });
    return value.id;
  }

  /** News of what someone else did. */
  hear(taskId: string): void {
    this.apply({
      id: Ids.next(),
      type: "put",
      target: {
        kind: "notification",
        value: {
          ...this.#base(),
          id: Ids.next(),
          taskId,
          title: "Call mom",
          at: this.h.clock.now().toISOString(),
          readAt: null,
          snoozedUntil: null,
          event: "commented",
          actor: "Robin",
          text: "Done?",
        },
      },
    });
  }

  /** Move the clock and have the server check. */
  wait(ms: number): void {
    this.h.clock.advance(ms);
    this.h.reminders.check();
  }

  /** What to notify of. */
  async list(hours = 48): Promise<PhoneNotices> {
    const response = await this.h.send(
      "GET",
      `/api/notifications?hours=${String(hours)}`,
      undefined,
      this.#cookie,
    );
    return Harness.json(response);
  }

  /** The only notification that waits. */
  async waiting(): Promise<PhoneNotice> {
    const { waiting } = await this.list();
    const [only] = waiting;
    if (only === undefined || waiting.length > 1) {
      throw new Error(`${String(waiting.length)} notifications wait`);
    }
    return only;
  }

  /** Answer a notification; returns the status. */
  async answer(id: string, body: unknown): Promise<number> {
    const response = await this.h.send(
      "POST",
      `/api/notifications/${id}/answer`,
      body,
      this.#cookie,
    );
    return response.status;
  }

  /** A task as it is now. */
  task(id: string): Task | undefined {
    return this.h.workspace.state(this.#userId).task.get(id);
  }

  /** The notifications as they are now. */
  notes(): Notification[] {
    return [...this.h.workspace.state(this.#userId).notification.values()];
  }
}

describe("what a phone sets alarms for", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("needs a signed-in user", async () => {
    const h = Harness.open();
    expect((await h.send("GET", "/api/notifications")).status).toBe(401);
  });

  it("is what the server will notify of, under the same ids", async () => {
    const phone = await Phone.open();
    const taskId = phone.add("Call mom today at 9am");
    phone.add("Stretch !every 2 hours at 5am");
    phone.add("Much later jan 5 2027 at 9am");
    const { waiting, coming } = await phone.list(6);
    expect(waiting).toStrictEqual([]);
    expect(coming.map(({ title, at }) => [title, at])).toStrictEqual([
      ["Stretch", "2026-12-17T10:00:00.000Z"],
      ["Stretch", "2026-12-17T12:00:00.000Z"],
      ["Call mom", "2026-12-17T13:30:00.000Z"],
      ["Stretch", "2026-12-17T14:00:00.000Z"],
    ]);
    expect(coming[2]).toMatchObject({
      taskId,
      body: "Reminder",
      completions: 0,
      snoozable: true,
    });
    phone.wait(6 * HOUR);
    const went = await phone.list();
    expect(new Set(went.waiting.map(({ id }) => id))).toStrictEqual(
      new Set(coming.map(({ id }) => id)),
    );
  });

  it("does not lose what came due since the last check", async () => {
    const phone = await Phone.open();
    phone.add("Call mom 9am !0m");
    const { coming } = await phone.list();
    phone.h.clock.advance(5 * HOUR);
    const { waiting } = await phone.list();
    expect(waiting).toHaveLength(1);
    expect(waiting.map(({ id }) => id)).toStrictEqual(
      coming.map(({ id }) => id),
    );
  });

  it("does not lose what comes due while it is asked", async () => {
    const phone = await Phone.open();
    phone.add("Call mom 9am !0m");
    phone.h.clock.advance(5 * HOUR - 2);
    const now = phone.h.clock.now.bind(phone.h.clock);
    vi.spyOn(phone.h.clock, "now").mockImplementation(() => {
      phone.h.clock.advance(1);
      return now();
    });
    const { waiting, coming } = await phone.list();
    expect([...waiting, ...coming]).toHaveLength(1);
  });

  it("does not lose what could not be saved at first", async () => {
    const phone = await Phone.open();
    phone.add("Call mom 9am !0m");
    phone.h.clock.advance(5 * HOUR);
    vi.spyOn(phone.h.workspace, "apply").mockImplementationOnce(() => {
      throw new Error("Disk full");
    });
    expect(() => phone.h.reminders.check()).toThrow("Disk full");
    expect((await phone.list()).waiting).toHaveLength(1);
  });

  it("has the daily plan of each day, with what is due then", async () => {
    const phone = await Phone.open();
    phone.set("dailyPlan", "08:00");
    phone.add("Pay rent tomorrow");
    phone.add("Buy milk today");
    const { coming } = await phone.list(48);
    expect(coming).toMatchObject([
      { title: "Plan your day: 1 due today", at: "2026-12-17T13:00:00.000Z" },
      {
        title: "Plan your day: 1 due today, 1 overdue",
        at: "2026-12-18T13:00:00.000Z",
        body: "Daily plan",
        taskId: null,
        completions: null,
      },
    ]);
  });

  it("has a snoozed reminder at its new time", async () => {
    const phone = await Phone.open();
    phone.add("Call mom today at 9am");
    phone.wait(5 * HOUR);
    const { id } = await phone.waiting();
    expect(await phone.answer(id, { action: "snooze", phrase: "2h" })).toBe(
      200,
    );
    expect(await phone.list()).toMatchObject({
      waiting: [],
      coming: [{ id, at: "2026-12-17T16:00:00.000Z" }],
    });
  });

  it("counts a snooze from when it was written, however often and late it arrives", async () => {
    const phone = await Phone.open();
    phone.add("Call mom today at 9am");
    phone.wait(5 * HOUR);
    const { id } = await phone.waiting();
    const written = phone.h.clock.now().toISOString();
    const answer = { action: "snooze", phrase: "2h", at: written };
    await phone.answer(id, answer);
    phone.wait(HOUR);
    await phone.answer(id, answer);
    const at = "2026-12-17T16:00:00.000Z";
    expect((await phone.list()).coming).toMatchObject([{ id, at }]);
    // Even when it is over by then.
    phone.wait(2 * HOUR);
    await phone.answer(id, answer);
    expect((await phone.list()).waiting).toMatchObject([{ id, at }]);
  });

  it("brings back at once what was to come back before the answer arrived", async () => {
    const phone = await Phone.open();
    phone.add("Call mom today at 9am");
    phone.wait(5 * HOUR);
    const { id } = await phone.waiting();
    const until = new Date(phone.h.clock.now().getTime() + 10 * MINUTE);
    phone.wait(HOUR);
    await phone.answer(id, { action: "snooze", until: until.toISOString() });
    const at = "2026-12-17T14:10:00.000Z";
    expect((await phone.list()).waiting).toMatchObject([{ id, at }]);
  });

  it("does not let a late snooze undo what was chosen elsewhere since", async () => {
    const phone = await Phone.open();
    phone.add("Call mom today at 9am");
    phone.wait(5 * HOUR);
    const { id } = await phone.waiting();
    const at = phone.h.clock.now().toISOString();
    await phone.answer(id, { action: "snooze", phrase: "3h" });
    phone.wait(HOUR);
    await phone.answer(id, { action: "snooze", phrase: "10m", at });
    expect(await phone.list()).toMatchObject({
      waiting: [],
      coming: [{ id, at: "2026-12-17T17:00:00.000Z" }],
    });
    await phone.answer(id, { action: "read" });
    await phone.answer(id, { action: "snooze", phrase: "10m", at });
    expect((await phone.list()).waiting).toStrictEqual([]);
  });

  it.each([
    ["words", { phrase: "2h", at: "2026-12-17T14:00:00.000Z" }],
    ["a time", { until: "2026-12-17T16:00:00.000Z" }],
  ])(
    "does not let a snooze in %s that is sent again undo a newer one",
    async (_, first) => {
      const phone = await Phone.open();
      phone.add("Call mom today at 9am");
      phone.wait(5 * HOUR);
      const { id } = await phone.waiting();
      const answer = { action: "snooze", ...first };
      await phone.answer(id, answer);
      await phone.answer(id, { action: "snooze", phrase: "5h" });
      phone.wait(10 * MINUTE);
      expect(await phone.answer(id, answer)).toBe(200);
      expect((await phone.list()).coming).toMatchObject([
        { id, at: "2026-12-17T19:00:00.000Z" },
      ]);
    },
  );

  it("does not let a phone's clock that is fast put a snooze off further", async () => {
    const phone = await Phone.open();
    phone.add("Call mom today at 9am");
    phone.wait(5 * HOUR);
    const { id } = await phone.waiting();
    const at = new Date(phone.h.clock.now().getTime() + HOUR).toISOString();
    const answer = { action: "snooze", phrase: "2h", at };
    await phone.answer(id, answer);
    const coming = [{ at: "2026-12-17T16:00:00.000Z" }];
    expect((await phone.list()).coming).toMatchObject(coming);
    // Nor when it is sent again.
    phone.wait(30 * MINUTE);
    await phone.answer(id, answer);
    expect((await phone.list()).coming).toMatchObject(coming);
  });

  it("leaves out what is a day old, and reminders of what is done", async () => {
    const phone = await Phone.open();
    const taskId = phone.add("Call mom today at 9am");
    phone.add("Call dad today at 9am", true);
    phone.wait(5 * HOUR);
    phone.apply({
      id: Ids.next(),
      type: "complete",
      taskId,
      at: phone.h.clock.now().toISOString(),
      today: "2026-12-17",
    });
    expect(await phone.waiting()).toMatchObject({
      title: "Call dad",
      completions: null,
    });
    phone.wait(24 * HOUR);
    expect((await phone.list()).waiting).toStrictEqual([]);
  });

  it("has news, which can only be read", async () => {
    const phone = await Phone.open();
    phone.hear(phone.add("Call mom"));
    const news = await phone.waiting();
    expect(news).toMatchObject({
      title: "Call mom",
      body: "Robin commented: Done?",
      completions: null,
      snoozable: false,
    });
    expect(await phone.answer(news.id, { action: "read" })).toBe(200);
    expect((await phone.list()).waiting).toStrictEqual([]);
  });
});

describe("answers from a phone", () => {
  it("completes a repeating task once, even when sent twice", async () => {
    const phone = await Phone.open();
    const taskId = phone.add("Water plants every day at 9am");
    phone.wait(5 * HOUR);
    const { id, completions } = await phone.waiting();
    const answer = { action: "complete", completions };
    expect(await phone.answer(id, answer)).toBe(200);
    expect(await phone.answer(id, answer)).toBe(200);
    expect(phone.task(taskId)).toMatchObject({
      completionCount: 1,
      due: { date: "2026-12-18" },
    });
    expect(phone.notes()[0]?.readAt).not.toBeNull();
  });

  it("can come before the server's next check", async () => {
    const phone = await Phone.open();
    const id = phone.add("Call mom 9am !0m");
    const { coming } = await phone.list();
    phone.h.clock.advance(5 * HOUR);
    const answer = { action: "complete", completions: 0 };
    expect(await phone.answer(coming[0]?.id ?? "", answer)).toBe(200);
    expect(phone.task(id)?.completedAt).not.toBeNull();
  });

  it("does not reopen what was completed elsewhere", async () => {
    const phone = await Phone.open();
    const taskId = phone.add("Call mom today at 9am");
    phone.wait(5 * HOUR);
    const { id } = await phone.waiting();
    const answer = { action: "complete", completions: 0 };
    await phone.answer(id, answer);
    await phone.answer(id, answer);
    expect(phone.task(taskId)?.completedAt).not.toBeNull();
  });

  it("snoozes until a moment", async () => {
    const phone = await Phone.open();
    phone.add("Call mom today at 9am");
    phone.wait(5 * HOUR);
    const { id } = await phone.waiting();
    const until = "2026-12-17T14:10:00.000Z";
    expect(await phone.answer(id, { action: "snooze", until })).toBe(200);
    expect(phone.notes()[0]?.snoozedUntil).toBe(until);
  });

  it("refuses what it does not know or cannot read", async () => {
    const phone = await Phone.open();
    phone.add("Call mom today at 9am");
    phone.wait(5 * HOUR);
    const { id } = await phone.waiting();
    expect(await phone.answer("none", { action: "read" })).toBe(404);
    for (const body of [
      {},
      { action: "dance" },
      { action: "complete" },
      { action: "complete", completions: -1 },
      { action: "snooze" },
      { action: "snooze", phrase: "later" },
      { action: "snooze", until: "soon" },
    ]) {
      expect(await phone.answer(id, body)).toBe(400);
    }
  });
});
