/** @file Tests for adding tasks by email, against an IMAP server on this computer. */

import { afterEach, describe, expect, it } from "vitest";

import { addressWith, secretsIn } from "../src/inbound/address.js";
import { loadConfig } from "../src/shared/config.js";
import { harness, send, signedIn, type Harness } from "./harness.js";
import { ImapSource } from "./imap-source.js";

const open: ImapSource[] = [];

afterEach(() => {
  for (const source of open.splice(0)) {
    source.close();
  }
});

/** A signed-in owner whose server reads a mailbox. */
class Desk {
  readonly h: Harness;
  readonly cookie: string;
  readonly inbox: string[];
  readonly source: ImapSource;

  private constructor(
    h: Harness,
    cookie: string,
    inbox: string[],
    source: ImapSource,
  ) {
    this.h = h;
    this.cookie = cookie;
    this.inbox = inbox;
    this.source = source;
  }

  /** Sign in with a mailbox that holds one old message, and run the first check. */
  static async open(): Promise<Desk> {
    const inbox = ["To: someone@example.com\r\nSubject: Old\r\n\r\nOld\r\n"];
    const source = new ImapSource(() => inbox);
    open.push(source);
    const h = harness(null, await source.listen());
    const desk = new Desk(h, await signedIn(h), inbox, source);
    await h.inbound.check();
    return desk;
  }

  /** The signed-in user. */
  get userId(): string {
    return this.h.store.userIds()[0] ?? "";
  }

  /** The id of a project by name. */
  projectId(name: string): string {
    const projects = this.h.workspace.state(this.userId).project.values();
    return [...projects].find((project) => project.name === name)?.id ?? "";
  }

  /** Make an address for a project; returns it. */
  address(project = "Inbox"): string {
    this.h.inbound.create(this.userId, this.projectId(project));
    return this.h.inbound.list(this.userId).at(-1)?.address ?? "";
  }

  /** Receive a message and check the mailbox; returns how many tasks were added. */
  receive(headers: readonly string[], body: string): Promise<number> {
    const text = [...headers, "", body, ""].join("\n");
    this.inbox.push(text.replaceAll("\n", "\r\n"));
    return this.h.inbound.check();
  }

  /** The newest task. */
  task(): object | undefined {
    const tasks = this.h.workspace.state(this.userId).task;
    return [...tasks.values()].at(-1);
  }

  /** Every task's title. */
  titles(): string[] {
    const tasks = this.h.workspace.state(this.userId).task;
    return [...tasks.values()].map(({ title }) => title);
  }
}

describe("email to an address", () => {
  it("becomes a task: the subject is the task line and the text the description", async () => {
    const desk = await Desk.open();
    const added = await desk.receive(
      [
        `To: Tasks <${desk.address().toUpperCase()}>`,
        "Subject: Fwd: RE: Pay the plumber tomorrow p1 @home",
      ],
      "He came on Monday.\n\nInvoice 12.",
    );
    expect(added).toBe(1);
    expect(desk.task()).toMatchObject({
      title: "Pay the plumber",
      priority: 1,
      labels: ["home"],
      due: { date: "2026-12-18" },
      projectId: desk.projectId("Inbox"),
      description: "He came on Monday.\n\nInvoice 12.",
    });
  });

  it("goes to the project of the address, or the Inbox once that is gone", async () => {
    const desk = await Desk.open();
    desk.h.workspace.act(desk.userId, (state) => {
      const inbox = state.project.get(desk.projectId("Inbox"));
      return inbox === undefined
        ? []
        : [
            {
              id: "add",
              type: "put",
              target: {
                kind: "project",
                value: { ...inbox, id: "trip", name: "Trip", isInbox: false },
              },
            },
          ];
    });
    const to = `Delivered-To: ${desk.address("Trip")}`;
    await desk.receive([to, "Subject: Pack"], "");
    expect(desk.task()).toMatchObject({ title: "Pack", projectId: "trip" });
    desk.h.workspace.act(desk.userId, () => [
      {
        id: "remove",
        type: "delete",
        at: desk.h.clock.now().toISOString(),
        kind: "project",
        entityId: "trip",
      },
    ]);
    await desk.receive([to, "Subject: Late"], "");
    expect(desk.task()).toMatchObject({
      title: "Late",
      projectId: desk.projectId("Inbox"),
    });
  });

  it("keeps attached files in a comment, and reads HTML as text", async () => {
    const desk = await Desk.open();
    await desk.receive(
      [
        `Cc: ${desk.address()}`,
        "Subject: =?utf-8?B?Q2Fmw6k=?=",
        "MIME-Version: 1.0",
        'Content-Type: multipart/mixed; boundary="b"',
      ],
      [
        "--b",
        "Content-Type: text/html; charset=utf-8",
        "",
        "<p>Order <b>two</b></p><script>bad()</script>",
        "--b",
        "Content-Type: text/plain",
        'Content-Disposition: attachment; filename="menu.txt"',
        "",
        "Soup",
        "--b--",
      ].join("\n"),
    );
    expect(desk.task()).toMatchObject({
      title: "Café",
      description: "Order two",
    });
    const { comment } = desk.h.workspace.state(desk.userId);
    const [first] = comment.values();
    expect(first?.attachments).toMatchObject([
      { name: "menu.txt", type: "text/plain" },
    ]);
    const id = first?.attachments[0]?.id ?? "";
    const { bytes } = await desk.h.files.open(desk.userId, id);
    expect(Buffer.from(bytes).toString().trim()).toBe("Soup");
  });

  it.each([
    ["Subject: tomorrow", "", "tomorrow"],
    ["Subject: ", "\nCall Ana\nSoon", "Call Ana"],
    ["X-Other: 1", "", "Email without a subject"],
    [`Subject: ${"long ".repeat(200)}`, "", `${"long ".repeat(99)}long…`],
  ])("always finds a title: %s", async (header, body, title) => {
    const desk = await Desk.open();
    await desk.receive([`To: ${desk.address()}`, header], body);
    expect(desk.titles()).toEqual([title]);
  });

  it("is left alone when it is for someone else or an address that was removed", async () => {
    const desk = await Desk.open();
    const address = desk.address();
    await desk.receive(["To: someone@example.com", "Subject: Private"], "");
    desk.h.inbound.remove(desk.userId, address);
    expect(desk.h.inbound.list(desk.userId)).toEqual([]);
    await desk.receive([`To: ${address}`, "Subject: Too late"], "");
    expect(desk.titles()).toEqual([]);
    expect(desk.source.commands.join("\n")).not.toMatch(/STORE|SELECT|EXPUNGE/);
  });
});

describe("reading the mailbox", () => {
  it("takes each message once, and none from before it was set up", async () => {
    const desk = await Desk.open();
    const to = `To: ${desk.address()}`;
    await desk.receive([to, "Subject: One"], "");
    expect(await desk.h.inbound.check()).toBe(0);
    await desk.receive([to, "Subject: Two"], "");
    expect(desk.titles()).toEqual(["One", "Two"]);
    // Renumbered: start from its new end instead of taking everything again.
    desk.source.validity++;
    expect(await desk.h.inbound.check()).toBe(0);
    await desk.receive([to, "Subject: Three"], "");
    expect(desk.titles()).toEqual(["One", "Two", "Three"]);
  });
});

describe("the routes", () => {
  it("make, list, and remove addresses, and check at once", async () => {
    const desk = await Desk.open();
    const call = async (path: string, body: unknown): Promise<unknown> => {
      const url = `/api/inbound${path}`;
      return (await send(desk.h, "POST", url, body, desk.cookie)).json();
    };
    const projectId = desk.projectId("Inbox");
    await call("", { projectId });
    expect(await call("", { projectId })).toEqual({ created: true });
    const listed: unknown = await (
      await send(desk.h, "GET", "/api/inbound", undefined, desk.cookie)
    ).json();
    const address = desk.h.inbound.list(desk.userId)[0]?.address ?? "";
    expect(address).toMatch(/^tasks\+[a-z2-9]{20}@example\.com$/);
    expect(listed).toEqual({
      configured: true,
      addresses: [{ address, projectId: null }],
    });
    expect(await call("/check", {})).toEqual({ checked: true });
    expect(await call("", { projectId: "nope" })).toMatchObject({
      error: { message: "No such project" },
    });
    await call("/remove", { address });
    expect(desk.h.inbound.list(desk.userId)).toEqual([]);
    open[0]?.close();
  });

  it("say when there is no mailbox, or it cannot be read", async () => {
    const none = harness();
    const cookie = await signedIn(none);
    const check = await send(none, "POST", "/api/inbound/check", {}, cookie);
    expect(check.status).toBe(409);
    const source = new ImapSource(() => []);
    open.push(source);
    const url = (await source.listen()).replace("secret", "wrong");
    const locked = harness(null, url);
    const answer = await send(
      locked,
      "POST",
      "/api/inbound/check",
      {},
      await signedIn(locked),
    );
    expect(answer.status).toBe(502);
  });
});

describe("addresses", () => {
  it("are found among other recipients, in any case", () => {
    const secret = "abcdefghijkmnpqrstuv";
    const pattern = "Tasks+*@Example.com";
    const address = addressWith(pattern, secret).toUpperCase();
    expect(
      secretsIn(pattern, `To: a@example.com, "T" <${address}>\r\n`),
    ).toEqual(new Set([secret]));
    expect(secretsIn(pattern, "To: tasks+short@example.com")).toEqual(
      new Set(),
    );
    expect(secretsIn("*@t.example.com", `To: ${secret}@t.example.com`)).toEqual(
      new Set([secret]),
    );
  });

  it.each([
    ["http://example.com", "tasks+*@example.com", "WAYMARK_IMAP_URL"],
    ["imaps://mail.example.com", "tasks@example.com", "WAYMARK_MAIL_IN"],
    ["imaps://mail.example.com", undefined, "WAYMARK_MAIL_IN"],
  ])("need usable settings: %s and %s", (url, pattern, name) => {
    const env = { WAYMARK_IMAP_URL: url, WAYMARK_MAIL_IN: pattern };
    expect(() => loadConfig(env, "/")).toThrow(name);
  });
});
