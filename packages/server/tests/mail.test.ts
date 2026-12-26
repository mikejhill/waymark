/** @file Tests for email: what reminders and the daily plan say, and sending them over SMTP. */

import type { Notification, Task } from "@waymark/core";
import { WorkspaceStates, type Command } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import { MailService, SmtpSender, type Mail } from "../src/mail/index.ts";
import { harness, send, signedIn, type Harness } from "./harness.ts";
import { SmtpSink } from "./smtp-sink.ts";

const AT = "2026-12-17T09:00:00.000Z";
const BASE = { createdAt: AT, updatedAt: AT, deletedAt: null };
const ADDRESS = "mika@example.com";

let counter = 0;

/** Apply one entity as the owner. */
function put(
  h: Harness,
  target: Extract<Command, { type: "put" }>["target"],
): void {
  const id = `m${String(++counter)}`;
  h.workspace.apply(h.store.userIds()[0] ?? "", [{ id, type: "put", target }]);
}

/** Change a setting. */
function set(h: Harness, id: "email" | "dailyPlan", value: string): void {
  put(h, { kind: "setting", value: { ...BASE, id, value } });
}

/** Add a task due on a date, with an optional time. */
function addTask(
  h: Harness,
  id: string,
  title: string,
  date: string,
  time: string | null = null,
): void {
  const state = h.workspace.state(h.store.userIds()[0] ?? "");
  const value: Task = {
    ...BASE,
    id,
    title,
    description: "",
    projectId: WorkspaceStates.inboxOf(state)?.id ?? "",
    sectionId: null,
    parentId: null,
    order: "V",
    priority: 4,
    labels: [],
    due: { date, time, recurrence: null, text: "" },
    deadline: null,
    durationMinutes: null,
    uncompletable: false,
    completedAt: null,
    completionCount: 0,
    collapsed: false,
  };
  put(h, { kind: "task", value });
}

/** A notification about a task, or the daily plan. */
function note(taskId: string | null, title: string): Notification {
  return {
    ...BASE,
    id: "n",
    taskId,
    title,
    at: AT,
    readAt: null,
    snoozedUntil: null,
  };
}

/** A signed-in owner with an address, and a mail service that records. */
async function desk(
  publicUrl: string | null = "https://tasks.example.com",
): Promise<{
  readonly h: Harness;
  readonly cookie: string;
  readonly sent: Mail[];
  readonly mail: MailService;
  readonly userId: string;
}> {
  const h = harness();
  const cookie = await signedIn(h);
  set(h, "email", ADDRESS);
  const sent: Mail[] = [];
  const record = {
    send: async (mail: Mail): Promise<void> => {
      sent.push(mail);
      return Promise.resolve();
    },
  };
  const mail = new MailService(
    record,
    h.workspace,
    h.clock,
    publicUrl,
    () => undefined,
  );
  return { h, cookie, sent, mail, userId: h.store.userIds()[0] ?? "" };
}

describe("reminder email", () => {
  it("says what is due, where, and links to the task", async () => {
    const { h, mail, sent, userId } = await desk();
    addTask(h, "t1", "Call mom", "2026-12-17", "17:00");
    expect(await mail.deliver(userId, note("t1", "Call mom"))).toBe(true);
    expect(sent).toStrictEqual([
      {
        to: ADDRESS,
        subject: "Reminder: Call mom",
        text: "Call mom\nDue dec 17 2026 at 5pm\nIn Inbox\n\nOpen: https://tasks.example.com/?task=t1\n",
      },
    ]);
  });

  it("leaves the link out when the server does not know its address", async () => {
    const { h, mail, sent, userId } = await desk(null);
    addTask(h, "t1", "Call mom", "2026-12-17");
    await mail.deliver(userId, note("t1", "Call mom"));
    expect(sent[0]?.text).toBe("Call mom\nDue dec 17 2026\nIn Inbox\n");
  });

  it("says what someone else did", async () => {
    const { h, mail, sent, userId } = await desk();
    addTask(h, "t1", "Call mom", "2026-12-17");
    const news = { event: "commented", actor: "Bo", text: "Done?" } as const;
    await mail.deliver(userId, { ...note("t1", "Call mom"), ...news });
    await mail.deliver(userId, {
      ...note(null, "Trip"),
      event: "shared",
      actor: "Bo",
      projectId: "p1",
    });
    expect(sent.map(({ subject, text }) => [subject, text])).toStrictEqual([
      [
        "Call mom",
        "Call mom\nBo commented: Done?\n\nOpen: https://tasks.example.com/?task=t1\n",
      ],
      [
        "Trip",
        "Trip\nBo shared this project with you\n\nOpen: https://tasks.example.com/#/project/p1\n",
      ],
    ]);
  });

  it("is not sent without an address or a mail server", async () => {
    const { h, mail, sent, userId } = await desk();
    const none = new MailService(
      null,
      h.workspace,
      h.clock,
      null,
      () => undefined,
    );
    expect(await none.deliver(userId, note("t1", "Call mom"))).toBe(false);
    set(h, "email", "");
    expect(await mail.deliver(userId, note("t1", "Call mom"))).toBe(false);
    expect(sent).toStrictEqual([]);
  });
});

describe("the daily plan", () => {
  it("arrives once at the chosen time and lists overdue and today", async () => {
    const { h, mail, sent, userId } = await desk();
    h.reminders.check();
    set(h, "dailyPlan", "10:00");
    addTask(h, "t1", "Old bill", "2026-12-15");
    addTask(h, "t2", "Call mom", "2026-12-17", "17:00");
    addTask(h, "t3", "Water plants", "2026-12-17");
    addTask(h, "t4", "Next week", "2026-12-24");
    h.clock.advance(59 * 60_000);
    expect(h.reminders.check()).toBe(0);
    h.clock.advance(60_000);
    expect(h.reminders.check()).toBe(1);
    expect(h.reminders.check()).toBe(0);
    const [plan] = h.delivered;
    expect(plan).toMatchObject({
      taskId: null,
      title: "Plan your day: 2 due today, 1 overdue",
    });
    await mail.deliver(userId, plan ?? note(null, ""));
    expect(sent[0]?.text).toBe(
      "Overdue\n- Old bill (dec 15 2026)\n\nToday\n- 5pm Call mom\n- Water plants\n\n\nOpen: https://tasks.example.com/#/today\n",
    );
  });

  it("stays quiet on a day with nothing due", async () => {
    const { h } = await desk();
    h.reminders.check();
    set(h, "dailyPlan", "10:00");
    h.clock.advance(2 * 60 * 60_000);
    expect(h.reminders.check()).toBe(0);
  });
});

describe("sending over SMTP", () => {
  it("delivers to the one address, whatever the title holds", async () => {
    const sink = new SmtpSink();
    const sender = new SmtpSender(await sink.listen(), "waymark@example.com");
    await sender.send({
      to: ADDRESS,
      subject: "Reminder: Bcc: other@example.com",
      text: "Call mom\n",
    });
    sink.close();
    expect(sink.recipients).toStrictEqual([ADDRESS]);
    expect(sink.messages[0]).toContain("From: waymark@example.com");
    expect(sink.messages[0]).toContain("Call mom");
  });

  it("answers the test button through the API", async () => {
    const { h, cookie } = await desk();
    expect(
      await (await send(h, "GET", "/api/mail", undefined, cookie)).json(),
    ).toStrictEqual({ configured: true });
    const test = async (): Promise<Response> =>
      send(h, "POST", "/api/mail/test", {}, cookie);
    expect((await test()).status).toBe(200);
    expect(h.mailSender.sent).toMatchObject([{ to: ADDRESS }]);
    h.mailSender.failure = new Error("refused");
    expect((await test()).status).toBe(502);
    set(h, "email", "");
    expect((await test()).status).toBe(409);
  });
});
