/** @file Tests for webhooks: what is sent, to whom, how it is signed, and what happens when nobody answers. */

import { createHmac } from "node:crypto";
import { createServer, type IncomingMessage } from "node:http";

import { afterEach, describe, expect, it } from "vitest";

import { PublicAddresses } from "../src/shared/public-address.ts";
import { HttpWebhookSender } from "../src/webhooks/index.ts";
import { Harness } from "./harness.ts";

/** A value decoded from a response or message. */
type Json = Record<string, unknown>;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ALL = [
  "added",
  "changed",
  "completed",
  "deleted",
  "comments",
  "projects",
  "reminders",
];

/** A signed-in owner with a webhook and an API token. */
class Desk {
  readonly h: Harness;
  readonly cookie: string;
  readonly #token: string;
  secret = "";

  private constructor(h: Harness, cookie: string, token: string) {
    this.h = h;
    this.cookie = cookie;
    this.#token = token;
  }

  /** Sign in and make a webhook for some topics. */
  static async open(topics: readonly string[] = ALL): Promise<Desk> {
    const h = Harness.open();
    const cookie = await h.signIn();
    const body = {
      name: "Script",
      scopes: ["tasks:write", "projects:write", "delete"],
    };
    const made = await h.send("POST", "/api/tokens", body, cookie);
    const { secret } = await Harness.json<{ secret: string }>(made);
    const desk = new Desk(h, cookie, secret);
    const hook = await desk.call("", { url: "https://example.com/h", topics });
    desk.secret = String(hook["secret"]);
    return desk;
  }

  /** Call a webhook route as the signed-in user. */
  async call(path: string, body: unknown): Promise<Json> {
    const url = `/api/webhooks${path}`;
    const response = await this.h.send("POST", url, body, this.cookie);
    return Harness.json<Json>(response);
  }

  /** The first webhook as its owner sees it. */
  async hook(): Promise<Json> {
    const url = "/api/webhooks";
    const response = await this.h.send("GET", url, undefined, this.cookie);
    const { webhooks } = await Harness.json<{ webhooks: Json[] }>(response);
    return webhooks[0] ?? {};
  }

  /** Use the API; returns the id of what came back. */
  async api(method: string, path: string, body?: unknown): Promise<string> {
    const response = await this.h.app.request(`/api/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${this.#token}` },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(text);
    }
    return text === "" ? "" : String(Harness.parse<Json>(text)["id"]);
  }

  /** Let messages go out; returns everything sent so far, decoded. */
  async sent(): Promise<{ type: string; data: Json }[]> {
    await this.h.webhooks.deliveries.flush();
    return this.h.webhookSender.sent.map(({ body }) =>
      Harness.parse<{ type: string; data: Json }>(body),
    );
  }

  /** The types of everything sent so far. */
  async types(): Promise<string[]> {
    return (await this.sent()).map(({ type }) => type);
  }
}

describe("webhook messages", () => {
  it("say what happened, to what, and who did it, in order", async () => {
    const desk = await Desk.open();
    const id = await desk.api("POST", "/tasks", { line: "Pack today" });
    await desk.api("PATCH", `/tasks/${id}`, { priority: 1 });
    const comment = { taskId: id, body: "Light" };
    await desk.api("POST", "/comments", comment);
    await desk.api("POST", `/tasks/${id}/complete`);
    await desk.api("POST", `/tasks/${id}/reopen`);
    await desk.api("DELETE", `/tasks/${id}`);
    await desk.api("POST", "/projects", { name: "Trip" });
    const sent = await desk.sent();
    expect(sent.map(({ type }) => type)).toStrictEqual([
      "task.added",
      "task.changed",
      "comment.added",
      "task.completed",
      "task.reopened",
      "task.deleted",
      "project.added",
    ]);
    expect(sent[1]?.data).toMatchObject({
      actor: { name: "Mika" },
      detail: "priority",
      task: { id, title: "Pack", priority: 1 },
    });
    expect(sent[2]?.data).toMatchObject({ comment: { authorName: "Mika" } });
    expect(await desk.hook()).toMatchObject({
      active: true,
      lastError: null,
      lastSentAt: "2026-12-17T09:00:00.000Z",
    });
  });

  it("are only the ones asked for", async () => {
    const desk = await Desk.open(["completed"]);
    const id = await desk.api("POST", "/tasks", { title: "Pack" });
    await desk.api("POST", `/tasks/${id}/complete`);
    expect(await desk.types()).toStrictEqual(["task.completed"]);
  });

  it("are signed as the Standard Webhooks specification has it", async () => {
    const desk = await Desk.open();
    await desk.api("POST", "/tasks", { title: "Pack" });
    await desk.sent();
    const message = desk.h.webhookSender.sent[0];
    const headers = message?.headers ?? {};
    const key = Buffer.from(desk.secret.replace("whsec_", ""), "base64");
    const signed = [
      headers["webhook-id"],
      headers["webhook-timestamp"],
      message?.body,
    ].join(".");
    expect(headers["webhook-signature"]).toBe(
      `v1,${createHmac("sha256", key).update(signed).digest("base64")}`,
    );
    expect(headers["webhook-timestamp"]).toBe("1797498000");
  });

  it("tell of reminders that come due", async () => {
    const desk = await Desk.open(["reminders"]);
    desk.h.reminders.check();
    await desk.api("POST", "/tasks", { line: "Call today 9:30am !5m" });
    desk.h.clock.advance(26 * MINUTE);
    desk.h.reminders.check();
    expect(await desk.sent()).toMatchObject([
      { type: "reminder.due", data: { task: { title: "Call" } } },
    ]);
  });
});

describe("a webhook that does not answer", () => {
  it("is tried again later, with the messages still in order", async () => {
    const desk = await Desk.open();
    desk.h.webhookSender.answer = 500;
    await desk.api("POST", "/tasks", { title: "One" });
    await desk.sent();
    await desk.api("POST", "/tasks", { title: "Two" });
    await desk.sent();
    expect(desk.h.webhookSender.sent).toHaveLength(1);
    expect(await desk.hook()).toMatchObject({
      active: true,
      lastError: "The address answered 500",
    });
    desk.h.webhookSender.answer = 204;
    desk.h.clock.advance(MINUTE);
    expect(await desk.sent()).toMatchObject(
      ["One", "One", "Two"].map((title) => ({ data: { task: { title } } })),
    );
    const [first, again] = desk.h.webhookSender.sent;
    expect(again?.headers["webhook-id"]).toBe(first?.headers["webhook-id"]);
  });

  it("is turned off after days of failures, and can be turned on again", async () => {
    const desk = await Desk.open();
    desk.h.webhookSender.answer = new Error("Nothing answered");
    await desk.api("POST", "/tasks", { title: "One" });
    for (let day = 0; day < 10; day++) {
      await desk.sent();
      desk.h.clock.advance(DAY);
    }
    const hook = await desk.hook();
    expect(hook).toMatchObject({
      active: false,
      lastError: "Nothing answered",
    });
    expect(desk.h.webhookSender.sent).toHaveLength(9);
    await desk.api("POST", "/tasks", { title: "Missed" });

    desk.h.webhookSender.answer = 200;
    await desk.call("/resume", { id: hook["id"] });
    await desk.api("POST", "/tasks", { title: "Two" });
    const last = (await desk.sent()).at(-1);
    expect(last?.data).toMatchObject({ task: { title: "Two" } });
    expect(desk.h.webhookSender.sent).toHaveLength(10);
  });
});

describe("managing webhooks", () => {
  it("shows them without their secret, and removes them", async () => {
    const desk = await Desk.open(["added", "added"]);
    const hook = await desk.hook();
    expect(hook).toStrictEqual({
      id: expect.any(String) as unknown,
      url: "https://example.com/h",
      topics: ["added"],
      createdAt: "2026-12-17T09:00:00.000Z",
      active: true,
      lastSentAt: null,
      lastError: null,
    });
    await desk.call("/remove", { id: hook["id"] });
    await desk.api("POST", "/tasks", { title: "Pack" });
    expect(await desk.sent()).toStrictEqual([]);
    expect(await desk.call("/remove", { id: hook["id"] })).toMatchObject({
      error: { message: "No such webhook" },
    });
  });

  it("sends a test, and says when it does not arrive", async () => {
    const desk = await Desk.open();
    const { id } = await desk.hook();
    expect(await desk.call("/test", { id })).toStrictEqual({ sent: true });
    expect(await desk.types()).toStrictEqual(["test"]);
    desk.h.webhookSender.answer = 404;
    expect(await desk.call("/test", { id })).toMatchObject({
      error: { message: "The address answered 404" },
    });
  });

  it.each([
    [{ url: "ftp://example.com", topics: ["added"] }, "Use a web address"],
    [{ url: "https://example.com", topics: [] }, "Choose what to send"],
    [{ url: "https://example.com", topics: ["x"] }, "Choose what to send"],
    [{ url: "https://example.com", topics: "added" }, "as a list"],
  ])("turns down %j", async (body, message) => {
    const desk = await Desk.open();
    expect(JSON.stringify(await desk.call("", body))).toContain(message);
  });
});

describe("the HTTP sender", () => {
  const sender = new HttpWebhookSender();
  const servers: ReturnType<typeof createServer>[] = [];

  afterEach(() => {
    for (const server of servers.splice(0)) {
      server.close();
    }
  });

  /** Start a server that keeps what it gets; returns its port. */
  async function listen(
    seen: (request: IncomingMessage, body: string) => void,
  ): Promise<number> {
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        seen(request, Buffer.concat(chunks).toString());
        response.writeHead(202).end();
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    return Harness.addressOf(server).port;
  }

  it("posts the message and reports the status", async () => {
    const got: string[] = [];
    const port = await listen((request, body) => {
      got.push(`${String(request.method)} ${String(request.url)} ${body}`);
    });
    const url = `http://127.0.0.1:${String(port)}/hook`;
    const message = { url, headers: {}, body: "é", local: true };
    expect(await sender.send(message)).toBe(202);
    expect(got).toStrictEqual(["POST /hook é"]);
  });

  it.each(["127.0.0.1", "localhost", "[::1]"])(
    "keeps people who do not run the server away from %s",
    async (host) => {
      let reached = false;
      const port = await listen(() => {
        reached = true;
      });
      const url = `http://${host}:${String(port)}/`;
      await expect(
        sender.send({ url, headers: {}, body: "", local: false }),
      ).rejects.toThrow("Only the server's owner");
      expect(reached).toBe(false);
    },
  );

  it("says when a name does not exist", async () => {
    await expect(
      sender.send({
        url: "https://nowhere.invalid/",
        headers: {},
        body: "",
        local: false,
      }),
    ).rejects.toThrow("The address could not be found");
  });

  it("says when nothing answers", async () => {
    const port = await listen(() => undefined);
    servers.pop()?.close();
    const url = `http://127.0.0.1:${String(port)}/`;
    await expect(
      sender.send({ url, headers: {}, body: "", local: true }),
    ).rejects.toThrow("Nothing answered at the address");
  });

  it.each([
    ["10.1.2.3", true],
    ["172.31.0.1", true],
    ["169.254.169.254", true],
    ["::ffff:192.168.1.1", true],
    ["fd00::1", true],
    ["93.184.216.34", false],
    ["2606:4700::1111", false],
  ])("knows whether %s is private", (address, expected) => {
    expect(PublicAddresses.isPrivate(address)).toBe(expected);
  });

  it.each([{ all: true }, {}])(
    "refuses a name that means this computer, asked with %o",
    async (options) => {
      const error = await new Promise((resolve) => {
        PublicAddresses.lookup("localhost", options, resolve);
      });
      expect(error).toStrictEqual(PublicAddresses.outOfBounds());
    },
  );

  it("passes on that a name means nothing", async () => {
    const error = await new Promise((resolve) => {
      PublicAddresses.lookup("nothing.invalid", {}, resolve);
    });
    expect(error).toBeInstanceOf(Error);
  });

  it("hands over a public address in the form that was asked for", async () => {
    const ask = async (all: boolean): Promise<unknown> =>
      new Promise((resolve) => {
        PublicAddresses.lookup("93.184.216.34", { all }, (_error, address) => {
          resolve(address);
        });
      });
    expect(await ask(false)).toBe("93.184.216.34");
    expect(await ask(true)).toStrictEqual([
      { address: "93.184.216.34", family: 4 },
    ]);
  });
});
