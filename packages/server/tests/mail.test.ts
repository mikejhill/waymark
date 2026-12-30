/** @file Tests for email: what reminders and the daily plan say, and sending them over SMTP. */

import type { Notification, Task } from "@waymark/core";
import { WorkspaceStates, type Command } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import { MailService, SmtpSender, type Mail } from "../src/mail/index.ts";
import type { SmtpSettings } from "../src/shared/config.ts";
import { Harness, Ids } from "./harness.ts";
import { SmtpSink } from "./smtp-sink.ts";

/** Sets up people who get email. */
class Desks {
  static readonly #at = "2026-12-17T09:00:00.000Z";
  static readonly #base = {
    createdAt: Desks.#at,
    updatedAt: Desks.#at,
    deletedAt: null,
  };
  static readonly address = "mika@example.com";

  /** Settings for a mail server. */
  static smtp(url: string, allowPlain: boolean): SmtpSettings {
    return { url, from: "waymark@example.com", allowPlain };
  }

  /** Change a setting. */
  static set(h: Harness, id: "email" | "dailyPlan", value: string): void {
    Desks.#put(h, { kind: "setting", value: { ...Desks.#base, id, value } });
  }

  /** Add a task due on a date, with a time after it or none, and "by" a deadline. */
  static addTask(h: Harness, id: string, title: string, due: string): void {
    const [when = "", deadline = null] = due.split(" by ");
    const [date = "", time = null] = when.split(" ");
    const state = h.workspace.state(h.store.users.ids()[0] ?? "");
    const value: Task = {
      ...Desks.#base,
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
      deadline,
      durationMinutes: null,
      uncompletable: false,
      completedAt: null,
      completionCount: 0,
      collapsed: false,
    };
    Desks.#put(h, { kind: "task", value });
  }

  /** A notification about a task, or the daily plan. */
  static note(taskId: string | null, title: string): Notification {
    return {
      ...Desks.#base,
      id: "n",
      taskId,
      title,
      at: Desks.#at,
      readAt: null,
      snoozedUntil: null,
    };
  }

  /** A signed-in owner with an address, and a mail service that records. */
  static async desk(
    publicUrl: string | null = "https://tasks.example.com",
  ): Promise<{
    readonly h: Harness;
    readonly cookie: string;
    readonly sent: Mail[];
    readonly mail: MailService;
    readonly userId: string;
  }> {
    const h = Harness.open();
    const cookie = await h.signIn();
    Desks.set(h, "email", Desks.address);
    const sent: Mail[] = [];
    const record = {
      send: async (mail: Mail): Promise<void> => {
        sent.push(mail);
        return Promise.resolve();
      },
    };
    const mail = new MailService({
      sender: record,
      workspace: h.workspace,
      clock: h.clock,
      publicUrl,
      onError: () => undefined,
    });
    return { h, cookie, sent, mail, userId: h.store.users.ids()[0] ?? "" };
  }

  /** Apply one entity as the owner. */
  static #put(
    h: Harness,
    target: Extract<Command, { type: "put" }>["target"],
  ): void {
    const id = Ids.next();
    h.workspace.apply(h.store.users.ids()[0] ?? "", [
      { id, type: "put", target },
    ]);
  }
}

describe("reminder email", () => {
  it("says what is due, where, and links to the task", async () => {
    const { h, mail, sent, userId } = await Desks.desk();
    Desks.addTask(h, "t1", "Call mom", "2026-12-17 17:00");
    expect(await mail.deliver(userId, Desks.note("t1", "Call mom"))).toBe(true);
    expect(sent).toStrictEqual([
      {
        to: Desks.address,
        subject: "Reminder: Call mom",
        text: "Call mom\nDue dec 17 2026 at 5pm\nIn Inbox\n\nOpen: https://tasks.example.com/?task=t1\n",
      },
    ]);
  });

  it("leaves the link out when the server does not know its address", async () => {
    const { h, mail, sent, userId } = await Desks.desk(null);
    Desks.addTask(h, "t1", "Call mom", "2026-12-17");
    await mail.deliver(userId, Desks.note("t1", "Call mom"));
    expect(sent[0]?.text).toBe("Call mom\nDue dec 17 2026\nIn Inbox\n");
  });

  it("says what someone else did", async () => {
    const { h, mail, sent, userId } = await Desks.desk();
    Desks.addTask(h, "t1", "Call mom", "2026-12-17");
    const news = { event: "commented", actor: "Bo", text: "Done?" } as const;
    await mail.deliver(userId, { ...Desks.note("t1", "Call mom"), ...news });
    await mail.deliver(userId, {
      ...Desks.note(null, "Trip"),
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
    const { h, mail, sent, userId } = await Desks.desk();
    const none = new MailService({
      sender: null,
      workspace: h.workspace,
      clock: h.clock,
      publicUrl: null,
      onError: () => undefined,
    });
    expect(await none.deliver(userId, Desks.note("t1", "Call mom"))).toBe(
      false,
    );
    Desks.set(h, "email", "");
    expect(await mail.deliver(userId, Desks.note("t1", "Call mom"))).toBe(
      false,
    );
    expect(sent).toStrictEqual([]);
  });
});

describe("account email", () => {
  it("does nothing without a mail server", async () => {
    const { h, userId } = await Desks.desk();
    const none = new MailService({
      sender: null,
      workspace: h.workspace,
      clock: h.clock,
      publicUrl: null,
      onError: () => undefined,
    });
    expect([none.configured, none.available]).toStrictEqual([false, false]);
    await none.alert(userId, "Signed in", "On a phone");
    expect(await none.code(Desks.address, "123456")).toBe(false);
    expect(await none.link(Desks.address, "Mika", "token")).toBe(false);
    expect(await none.replaced(Desks.address, "Mika")).toBe(false);
    await expect(none.test(userId)).rejects.toThrow("Set up email first");
  });

  it("goes once to each address, and links to the settings", async () => {
    const { mail, sent, userId } = await Desks.desk();
    await mail.alert(userId, "Signed in", "On a phone", Desks.address);
    await mail.alert(userId, "Signed in", "On a phone", "other@example.com");
    expect(sent.map(({ to }) => to)).toStrictEqual([
      Desks.address,
      Desks.address,
      "other@example.com",
    ]);
    expect(sent[0]?.text).toContain("/#/settings/security");
  });

  it("says in the log and to the tester when the mail server refuses", async () => {
    const { h, userId } = await Desks.desk();
    const reasons: string[] = [];
    const refused = new MailService({
      sender: { send: async () => Promise.reject(new Error("Mailbox full")) },
      workspace: h.workspace,
      clock: h.clock,
      publicUrl: null,
      onError: (reason) => reasons.push(reason),
    });
    await expect(refused.test(userId)).rejects.toThrow("did not accept");
    expect(reasons).toStrictEqual(["Mailbox full"]);
  });
});

describe("the daily plan", () => {
  it("arrives once at the chosen time and lists overdue and today", async () => {
    const { h, mail, sent, userId } = await Desks.desk();
    h.reminders.check();
    Desks.set(h, "dailyPlan", "10:00");
    Desks.addTask(h, "t1", "Old bill", "2026-12-15");
    Desks.addTask(h, "t2", "Call mom", "2026-12-17 17:00");
    Desks.addTask(h, "t3", "Water plants", "2026-12-17");
    Desks.addTask(h, "t4", "Next week", "2026-12-24");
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
    await mail.deliver(userId, plan ?? Desks.note(null, ""));
    expect(sent[0]?.text).toBe(
      "Overdue\n- Old bill (dec 15 2026)\n\nToday\n- 5pm Call mom\n- Water plants\n\n\nOpen: https://tasks.example.com/#/today\n",
    );
  });

  it("lists deadlines, and gives a time only on its own day", async () => {
    const { h, mail, sent, userId } = await Desks.desk();
    Desks.addTask(h, "t1", "File taxes", "2026-12-20 09:00 by 2026-12-17");
    Desks.addTask(h, "t2", "Send form", "2026-12-20 by 2026-12-15");
    await mail.deliver(userId, Desks.note(null, "Plan your day"));
    expect(sent[0]?.text).toContain(
      "Overdue\n- Send form (deadline dec 15 2026)\n\nToday\n- File taxes\n",
    );
  });

  it("stays quiet on a day with nothing due", async () => {
    const { h } = await Desks.desk();
    h.reminders.check();
    Desks.set(h, "dailyPlan", "10:00");
    h.clock.advance(2 * 60 * 60_000);
    expect(h.reminders.check()).toBe(0);
  });
});

describe("sending over SMTP", () => {
  it("delivers to the one address, whatever the title holds", async () => {
    const sink = new SmtpSink();
    const sender = new SmtpSender(Desks.smtp(await sink.listen(), true));
    await sender.send({
      to: Desks.address,
      subject: "Reminder: Bcc: other@example.com",
      text: "Call mom\n",
    });
    sink.close();
    expect(sink.recipients).toStrictEqual([Desks.address]);
    expect(sink.messages[0]).toContain("From: waymark@example.com");
    expect(sink.messages[0]).toContain("Call mom");
  });

  it.each(["mika(work)@example.com", "team:mika@example.com"])(
    "sends nothing to %s, which would reach another address",
    async (to) => {
      const sink = new SmtpSink();
      const sender = new SmtpSender(Desks.smtp(await sink.listen(), true));
      const sending = sender.send({ to, subject: "Reminder", text: "Call" });
      await expect(sending).rejects.toThrow("not a plain email address");
      sink.close();
      expect(sink.recipients).toStrictEqual([]);
    },
  );

  it("gives no password to a server without encryption, whatever its address says", async () => {
    const sink = new SmtpSink();
    const url = (await sink.listen()).replace("//", "//mika:secret@");
    const sender = new SmtpSender(
      Desks.smtp(`${url}?requireTLS=false&ignoreTLS=true`, false),
    );
    const mail = { to: Desks.address, subject: "Reminder", text: "Call mom" };
    await expect(sender.send(mail)).rejects.toThrow("STARTTLS");
    sink.close();
    expect(sink.commands.at(-1)).toBe("STARTTLS");
    expect(sink.commands.join()).not.toMatch(/AUTH|MAIL|RCPT/);
  });

  it("answers the test button through the API", async () => {
    const { h, cookie } = await Desks.desk();
    expect(
      await (await h.send("GET", "/api/mail", undefined, cookie)).json(),
    ).toStrictEqual({ configured: true });
    const test = async (): Promise<Response> =>
      h.send("POST", "/api/mail/test", {}, cookie);
    expect((await test()).status).toBe(200);
    expect(h.mailSender.sent).toMatchObject([{ to: Desks.address }]);
    h.mailSender.failure = new Error("refused");
    expect((await test()).status).toBe(502);
    Desks.set(h, "email", "");
    expect((await test()).status).toBe(409);
  });
});
