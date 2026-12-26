/** @file Tests for adding tasks by email, against an IMAP server on this computer. */

import { afterEach, describe, expect, it, vi } from "vitest";

import { addressWith, secretsIn } from "../src/inbound/address.ts";
import { loadConfig } from "../src/shared/config.ts";
import { harness, send, signedIn, type Harness } from "./harness.ts";
import { ImapSource } from "./imap-source.ts";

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

/** Add a project; its id is its name in lowercase. */
function addProject(desk: Desk, name: string): void {
  desk.h.workspace.act(desk.userId, (state) => {
    const inbox = state.project.get(desk.projectId("Inbox"));
    return inbox === undefined
      ? []
      : [
          {
            id: `add ${name}`,
            type: "put",
            target: {
              kind: "project",
              value: {
                ...inbox,
                id: name.toLowerCase(),
                name,
                isInbox: false,
              },
            },
          },
        ];
  });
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
    addProject(desk, "Trip");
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
    expect(desk.titles()).toStrictEqual([title]);
  });

  it("is left alone when it is for someone else or an address that was removed", async () => {
    const desk = await Desk.open();
    const address = desk.address();
    await desk.receive(["To: someone@example.com", "Subject: Private"], "");
    desk.h.inbound.remove(desk.userId, address);
    expect(desk.h.inbound.list(desk.userId)).toStrictEqual([]);
    await desk.receive([`To: ${address}`, "Subject: Too late"], "");
    expect(desk.titles()).toStrictEqual([]);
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
    expect(desk.titles()).toStrictEqual(["One", "Two"]);
    // Renumbered: start from its new end instead of taking everything again.
    desk.source.validity++;
    expect(await desk.h.inbound.check()).toBe(0);
    await desk.receive([to, "Subject: Three"], "");
    expect(desk.titles()).toStrictEqual(["One", "Two", "Three"]);
  });
});

/** A message in two parts: a text and attached files, by name. */
function withFiles(names: readonly string[]): [string[], string] {
  return [
    ["MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="b"'],
    [
      "--b",
      "Content-Type: text/plain",
      "",
      "See below",
      ...names.flatMap((name) => [
        "--b",
        "Content-Type: text/plain",
        `Content-Disposition: attachment; filename="${name}"`,
        "",
        "Soup",
      ]),
      "--b--",
    ].join("\n"),
  ];
}

/** Let no task be added. */
function failForAll({ h }: Desk): void {
  vi.spyOn(h.api, "addTask").mockImplementation(() => {
    throw new Error("The disk is full");
  });
}

describe("a message that is hard to take", () => {
  it("is not taken twice when the server stopped before noting how far it read", async () => {
    const desk = await Desk.open();
    addProject(desk, "Trip");
    const [first, second] = [desk.address(), desk.address("Trip")];
    const before = desk.h.store.instanceValue("mailCursor") ?? "";
    const [headers, body] = withFiles(["menu.txt"]);
    await desk.receive([`To: ${first}`, "Subject: One", ...headers], body);
    expect(desk.titles()).toStrictEqual(["One"]);
    desk.h.store.setInstanceValue("mailCursor", before);
    expect(await desk.h.inbound.check()).toBe(0);
    // Stopped between two addresses: only the second one is left to do.
    await desk.receive([`To: ${first}, ${second}`, "Subject: Two"], "");
    expect(desk.titles()).toStrictEqual(["One", "Two", "Two"]);
    const { secrets, ...cursor } = JSON.parse(
      desk.h.store.instanceValue("mailTaken") ?? "",
    ) as { secrets: string[] };
    expect(secrets).toHaveLength(2);
    desk.h.store.setInstanceValue(
      "mailTaken",
      JSON.stringify({ ...cursor, secrets: secrets.slice(0, 1) }),
    );
    desk.h.store.setInstanceValue("mailCursor", before);
    // The first message is before the one that was being taken, so it is not known any more.
    desk.inbox[1] = "To: someone@example.com\r\nSubject: Gone\r\n\r\n";
    expect(await desk.h.inbound.check()).toBe(1);
    expect(desk.titles()).toStrictEqual(["One", "Two", "Two", "Two"]);
  });

  it("is tried again when its task could not be kept, but not for ever", async () => {
    const desk = await Desk.open();
    addProject(desk, "Trip");
    const to = `To: ${desk.address()}, ${desk.address("Trip")}`;
    const addTask = desk.h.api.addTask.bind(desk.h.api);
    const adding = vi.spyOn(desk.h.api, "addTask");
    /** Fail for one of the two projects. */
    const failFor = (projectId: string): void => {
      adding.mockImplementation((userId, input) => {
        const view = addTask(userId, input);
        if (input.projectId === projectId) {
          throw new Error("The disk is full");
        }
        return view;
      });
    };
    failFor("trip");
    await expect(desk.receive([to, "Subject: Pay"], "")).rejects.toThrow(
      "tried again",
    );
    // Nothing is left of the task that failed, and the other one is there.
    expect(desk.titles()).toStrictEqual(["Pay"]);
    adding.mockRestore();
    expect(await desk.h.inbound.check()).toBe(1);
    expect(desk.titles()).toStrictEqual(["Pay", "Pay"]);

    failForAll(desk);
    const [headers, body] = withFiles(["menu.txt"]);
    const next = desk.receive([to, "Subject: Never", ...headers], body);
    await expect(next).rejects.toThrow("tried again");
    for (let tries = 2; tries < 5; tries++) {
      await expect(desk.h.inbound.check()).rejects.toThrow("tried again");
    }
    expect(await desk.h.inbound.check()).toBe(0);
    expect(desk.h.store.fileIds(desk.userId)).toStrictEqual([]);
    vi.restoreAllMocks();
    expect(await desk.receive([to, "Subject: Next"], "")).toBe(2);
  });

  it("is taken in the order it came, whatever order the mailbox answers in", async () => {
    const desk = await Desk.open();
    const to = `To: ${desk.address()}`;
    desk.source.isReversed = true;
    desk.inbox.push(`${to}\r\nSubject: One\r\n\r\n`);
    expect(await desk.receive([to, "Subject: Two"], "")).toBe(2);
    expect(desk.titles()).toStrictEqual(["One", "Two"]);
    expect(await desk.h.inbound.check()).toBe(0);
  });

  it("names the files that did not come along, and says when it was too large", async () => {
    const desk = await Desk.open();
    const to = `To: ${desk.address()}`;
    const names = Array.from({ length: 11 }, (_, at) => `${String(at)}.txt`);
    const [headers, body] = withFiles(names);
    await desk.receive([to, "Subject: Many", ...headers], body);
    expect(desk.task()).toMatchObject({
      description: "See below\n\nNot attached: 10.txt",
    });
    const long = Array.from(
      { length: 35 },
      (_, at) => `${"n".repeat(200)}${String(at)}`,
    );
    const [more, parts] = withFiles(long);
    await desk.receive([to, "Subject: Long", ...more], parts);
    expect(desk.task()).toMatchObject({
      title: "Long",
      description: expect.stringMatching(/n{99}…, and 5 more$/) as string,
    });
    desk.source.size = 36 * 1024 * 1024;
    await desk.receive([to, "Subject: Large"], "Never read");
    expect(desk.task()).toMatchObject({
      title: "Large",
      description:
        "This email is too large to bring over. Its text and files are only in the mailbox.",
    });
  });

  it("goes only where it was sent, whatever it says", async () => {
    const desk = await Desk.open();
    addProject(desk, "Trip");
    const [inbox, trip] = [desk.address(), desk.address("Trip")];
    await desk.receive(
      [`To: ${inbox}`, `Reply-To: ${trip}`, "Subject: Pack #Trip"],
      trip,
    );
    expect(desk.titles()).toHaveLength(1);
    expect(desk.task()).toMatchObject({ projectId: desk.projectId("Inbox") });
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
    expect(await call("", { projectId })).toStrictEqual({ created: true });
    const listed: unknown = await (
      await send(desk.h, "GET", "/api/inbound", undefined, desk.cookie)
    ).json();
    const address = desk.h.inbound.list(desk.userId)[0]?.address ?? "";
    expect(address).toMatch(/^tasks\+[a-z2-9]{20}@example\.com$/);
    expect(listed).toStrictEqual({
      configured: true,
      addresses: [{ address, projectId: null }],
    });
    expect(await call("/check", {})).toStrictEqual({ checked: true });
    expect(await call("", { projectId: "nope" })).toMatchObject({
      error: { message: "No such project" },
    });
    await call("/remove", { address });
    expect(desk.h.inbound.list(desk.userId)).toStrictEqual([]);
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
    ).toStrictEqual(new Set([secret]));
    expect(secretsIn(pattern, "To: tasks+short@example.com")).toStrictEqual(
      new Set(),
    );
    expect(
      secretsIn("*@t.example.com", `To: ${secret}@t.example.com`),
    ).toStrictEqual(new Set([secret]));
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
