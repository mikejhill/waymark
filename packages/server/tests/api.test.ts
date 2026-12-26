/** @file End-to-end tests of the HTTP API over an in-memory store. */

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Command } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import { Harness } from "./harness.ts";

describe("setup and sign-in", () => {
  it("reports health", async () => {
    const response = await Harness.open().send("GET", "/api/health");
    expect(await Requests.json(response)).toStrictEqual({
      status: "ok",
      version: "test",
    });
  });

  it("asks for setup on a new server, then creates the owner and an Inbox", async () => {
    const h = Harness.open();
    expect(
      await Requests.json(await h.send("GET", "/api/session")),
    ).toStrictEqual({
      setupRequired: true,
      resetsByEmail: false,
      user: null,
      expiresAt: null,
    });
    const cookie = await h.signIn();
    expect(cookie).toMatch(/^waymark_session=/);
    const session = await Requests.json(
      await h.send("GET", "/api/session", undefined, cookie),
    );
    expect(session).toMatchObject({
      setupRequired: false,
      user: { name: "Mika" },
    });
    expect(await Requests.inboxId(h, cookie)).not.toBe("");
  });

  it("refuses a second setup", async () => {
    const h = Harness.open();
    await h.signIn();
    const response = await h.send("POST", "/api/setup", {
      name: "Eve",
      password: "another long one",
    });
    expect(response.status).toBe(409);
  });

  it.each([
    [{ name: "", password: "long enough pass" }, 400],
    [{ name: "Mika", password: "short" }, 400],
    [{ name: "Mika" }, 400],
    [{ name: 3, password: "long enough pass" }, 400],
  ])("rejects setup details %j", async (body, status) => {
    expect((await Harness.open().send("POST", "/api/setup", body)).status).toBe(
      status,
    );
  });

  it("rejects a body that is not JSON", async () => {
    const h = Harness.open();
    const response = await h.app.request("/api/setup", {
      method: "POST",
      headers: { "x-waymark-client": "test" },
      body: "not json",
    });
    expect(response.status).toBe(400);
  });

  it("signs in with the right password and refuses the wrong one", async () => {
    const h = Harness.open();
    await h.signIn();
    const wrong = await h.send("POST", "/api/sign-in", {
      name: "mika",
      password: "wrong password!",
    });
    expect(wrong.status).toBe(401);
    const right = await h.send("POST", "/api/sign-in", {
      name: "mika",
      password: "correct horse battery",
    });
    expect(right.status).toBe(200);
    expect(Harness.cookieOf(right)).toMatch(/^waymark_session=/);
  });

  it("makes each try after five wrong ones wait", async () => {
    const h = Harness.open();
    await h.signIn();
    for (let attempt = 0; attempt < 5; attempt++) {
      await h.send("POST", "/api/sign-in", {
        name: "Mika",
        password: "nope nope nope",
      });
    }
    const blocked = await h.send("POST", "/api/sign-in", {
      name: "Mika",
      password: "correct horse battery",
    });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("30");
    expect(JSON.stringify(await Requests.json(blocked))).toContain(
      "try again in 30 seconds",
    );
    h.clock.advance(30 * 1000);
    const allowed = await h.send("POST", "/api/sign-in", {
      name: "Mika",
      password: "correct horse battery",
    });
    expect(allowed.status).toBe(200);
  });

  it("does not let a made-up forwarding header start the count again", async () => {
    const h = Harness.open();
    await h.signIn();
    const attempt = async (forwarded: string): Promise<Response> =>
      Promise.resolve(
        h.app.request("/api/sign-in", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-waymark-client": "test",
            "x-forwarded-for": forwarded,
          },
          body: JSON.stringify({ name: "Mika", password: "nope nope nope" }),
        }),
      );
    const answers = await Promise.all(
      Array.from({ length: 7 }, async (_, i) =>
        attempt(`198.51.100.${String(i)}, 203.0.113.9`),
      ),
    );
    expect(answers.map(({ status }) => status)).toStrictEqual([
      ...Array.from({ length: 5 }, () => 401),
      429,
      429,
    ]);
    // The proxy says this one comes from somewhere else.
    expect((await attempt("203.0.113.10")).status).toBe(401);
  });

  it("signs out and forgets the session", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    await h.send("POST", "/api/sign-out", {}, cookie);
    expect(
      (await h.send("GET", "/api/sync/changes", undefined, cookie)).status,
    ).toBe(401);
  });

  it("expires sessions after 30 days", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    h.clock.advance(31 * 24 * 60 * 60 * 1000);
    expect(
      (await h.send("GET", "/api/sync/changes", undefined, cookie)).status,
    ).toBe(401);
  });

  it("requires the client header on writes", async () => {
    const h = Harness.open();
    const response = await h.app.request("/api/setup", {
      method: "POST",
      body: "{}",
    });
    expect(response.status).toBe(403);
  });

  it("answers unknown API routes with 404", async () => {
    expect((await Harness.open().send("GET", "/api/nope")).status).toBe(404);
  });
});

describe("sync", () => {
  it("applies commands and returns the changes since the client's revision", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const inbox = await Requests.inboxId(h, cookie);
    const response = await h.send(
      "POST",
      `/api/sync/commands?${Requests.seen(h, 1)}`,
      {
        commands: [
          {
            id: "c1",
            type: "put",
            target: { kind: "task", value: Requests.task(inbox) },
          },
        ],
      },
      cookie,
    );
    const body = await Requests.json(response);
    expect(body["results"]).toStrictEqual([
      { id: "c1", status: "applied", error: null },
    ]);
    expect(body["rev"]).toBe(2);
    expect(body["changes"]).toStrictEqual([
      expect.objectContaining({ kind: "task", id: "t1", rev: 2 }),
    ]);
  });

  it("reports rejected commands without failing the batch", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const inbox = await Requests.inboxId(h, cookie);
    const body = await Requests.json(
      await h.send(
        "POST",
        "/api/sync/commands",
        {
          commands: [
            {
              id: "bad",
              type: "put",
              target: { kind: "task", value: Requests.task("missing") },
            },
            {
              id: "good",
              type: "put",
              target: { kind: "task", value: Requests.task(inbox) },
            },
          ],
        },
        cookie,
      ),
    );
    expect(body["results"]).toStrictEqual([
      {
        id: "bad",
        status: "rejected",
        error: expect.stringContaining(
          "project that does not exist",
        ) as unknown,
      },
      { id: "good", status: "applied", error: null },
    ]);
  });

  it("treats a retried command as already applied", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const inbox = await Requests.inboxId(h, cookie);
    const batch = {
      commands: [
        {
          id: "c1",
          type: "put",
          target: { kind: "task", value: Requests.task(inbox) },
        },
      ],
    };
    await h.send("POST", "/api/sync/commands", batch, cookie);
    const retry = await Requests.json(
      await h.send(
        "POST",
        `/api/sync/commands?${Requests.seen(h, 2)}`,
        batch,
        cookie,
      ),
    );
    expect(retry).toMatchObject({
      rev: 2,
      changes: [],
      results: [{ status: "applied" }],
    });
  });

  it("rejects malformed batches with the failing index", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const response = await h.send(
      "POST",
      "/api/sync/commands",
      { commands: [{ type: "boom" }] },
      cookie,
    );
    expect(response.status).toBe(400);
    expect(JSON.stringify(await Requests.json(response))).toContain(
      "Command 0 is invalid",
    );
    expect(
      (await h.send("POST", "/api/sync/commands", { nope: 1 }, cookie)).status,
    ).toBe(400);
    expect(
      (await h.send("GET", "/api/sync/changes?since=-1", undefined, cookie))
        .status,
    ).toBe(400);
  });

  it("tells a client ahead of the server to reload everything", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const body = await Requests.json(
      await h.send("GET", "/api/sync/changes?since=99", undefined, cookie),
    );
    expect(body).toMatchObject({ rev: 1, reset: true });
    expect(body["changes"]).toHaveLength(1);
  });

  it("tells a client of another epoch to reload everything", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const since = async (epoch: string): Promise<Record<string, unknown>> =>
      Requests.json(
        await h.send(
          "GET",
          `/api/sync/changes?since=1&epoch=${epoch}`,
          undefined,
          cookie,
        ),
      );
    const body = await since("before-the-restore");
    expect(body).toMatchObject({ rev: 1, reset: true });
    expect(body["changes"]).toHaveLength(1);
    expect(await since(String(body["epoch"]))).toMatchObject({
      reset: false,
      changes: [],
    });
  });

  it("refuses to go on for a tab whose account is not the one signed in", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const userId = h.store.users.ids()[0] ?? "";
    const as = async (id: string): Promise<number> =>
      (
        await h.app.request("/api/sync/changes?since=0", {
          headers: { cookie, "x-waymark-user": id },
        })
      ).status;
    expect(await as(userId)).toBe(200);
    expect(await as("someone-else")).toBe(401);
  });

  it("applies nothing from a device that last saw another epoch", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const value = Requests.task(await Requests.inboxId(h, cookie));
    const body = {
      commands: [{ id: "c1", type: "put", target: { kind: "task", value } }],
    };
    const post = async (query: string): Promise<Record<string, unknown>> =>
      Requests.json(
        await h.send("POST", `/api/sync/commands?${query}`, body, cookie),
      );
    expect(await post("since=1&epoch=old")).toMatchObject({
      results: [],
      reset: true,
      rev: 1,
    });
    expect(await post(Requests.seen(h, 1))).toMatchObject({
      results: [{ id: "c1", status: "applied" }],
      rev: 2,
    });
  });

  it("rejects an invalid command without holding up the others", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const inbox = await Requests.inboxId(h, cookie);
    const put = (id: string, changes: Record<string, unknown>): unknown => ({
      id,
      type: "put",
      target: { kind: "task", value: Requests.task(inbox, { ...changes, id }) },
    });
    const body = await Requests.json(
      await h.send(
        "POST",
        "/api/sync/commands",
        { commands: [put("a", { deadline: "2026-02-30" }), put("b", {})] },
        cookie,
      ),
    );
    expect(body["results"]).toMatchObject([
      { id: "a", status: "rejected" },
      { id: "b", status: "applied" },
    ]);
  });

  it("keeps what an earlier version stored, without what is invalid", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const userId = h.store.users.ids()[0] ?? "";
    const due = {
      date: "2026-02-30",
      time: "09:00",
      recurrence: null,
      text: "",
    };
    const value = Requests.task(await Requests.inboxId(h, cookie), {
      deadline: "2026-02-30",
      reminders: [
        { kind: "at", due },
        { kind: "at", due: { ...due, date: "2026-02-27" } },
      ],
    });
    for (const [id, data] of [
      ["t1", JSON.stringify(value)],
      ["t2", "not JSON"],
    ] as const) {
      h.store.entities.put(
        userId,
        { kind: "task", id, rev: 1, data },
        Requests.t,
      );
    }
    h.workspace.invalidate();
    expect([...h.workspace.state(userId).task.values()]).toMatchObject([
      {
        id: "t1",
        title: "Buy milk",
        deadline: null,
        reminders: [{ kind: "at", due: { date: "2026-02-27" } }],
      },
    ]);
  });

  it("tells a page from before an update to reload, and keeps its changes out", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const response = await h.app.request("/api/sync/changes?since=0", {
      headers: { cookie, "x-waymark-client": "web" },
    });
    expect(response.status).toBe(409);
  });

  it("does not apply changes from a device that has not seen this run of revisions", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const body = await Requests.json(
      await h.send(
        "POST",
        "/api/sync/commands?since=3",
        {
          commands: [
            {
              id: "a",
              type: "put",
              target: { kind: "task", value: Requests.task("x") },
            },
          ],
        },
        cookie,
      ),
    );
    expect(body).toMatchObject({ results: [], reset: true });
  });

  it("returns tombstones for purged entities", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const inbox = await Requests.inboxId(h, cookie);
    await h.send(
      "POST",
      "/api/sync/commands",
      {
        commands: [
          {
            id: "c1",
            type: "put",
            target: { kind: "task", value: Requests.task(inbox) },
          },
          { id: "c2", type: "purge", kind: "task", entityId: "t1" },
        ],
      },
      cookie,
    );
    const body = await Requests.json(
      await h.send(
        "GET",
        `/api/sync/changes?${Requests.seen(h, 2)}`,
        undefined,
        cookie,
      ),
    );
    expect(body["changes"]).toStrictEqual([
      { kind: "task", id: "t1", entity: null, rev: 3 },
    ]);
  });

  it("forgets changes and removals after a year, and lets devices from before start afresh", async () => {
    const h = Harness.open();
    await h.signIn();
    const userId = h.store.users.ids()[0] ?? "";
    const at = h.clock.now().toISOString();
    const label = (id: string): Command => ({
      id: `add ${id}`,
      type: "put",
      target: {
        kind: "label",
        value: {
          id,
          name: id,
          color: "slate",
          favorite: false,
          order: "a0",
          createdAt: at,
          updatedAt: at,
          deletedAt: null,
        },
      },
    });
    h.workspace.apply(userId, [label("kept"), label("gone")]);
    const { rev: early, epoch } = h.workspace.changesSince(userId, 0);
    const purge: Command = {
      id: "purge",
      type: "purge",
      kind: "label",
      entityId: "gone",
    };
    h.workspace.apply(userId, [purge]);
    const { rev: late } = h.workspace.changesSince(userId, 0);
    const idsSince = (rev: number): (string | boolean)[] => {
      const { reset, changes } = h.workspace.changesSince(userId, rev, epoch);
      return [
        reset,
        ...changes.flatMap(({ kind, id }) => (kind === "label" ? [id] : [])),
      ];
    };
    expect(idsSince(early)).toStrictEqual([false, "gone"]);
    const { changes: told } = h.workspace.changesSince(userId, early, epoch);
    expect(told).toMatchObject([{ id: "gone", entity: null }]);
    // A new device has nothing to remove.
    expect(idsSince(0)).toStrictEqual([false, "kept"]);

    h.clock.advance(364 * 24 * 60 * 60 * 1000);
    expect(h.workspace.upkeep.forgetOldChanges()).toBe(0);
    h.workspace.apply(userId, [label("recent")]);
    h.clock.advance(2 * 24 * 60 * 60 * 1000);
    expect(h.workspace.upkeep.forgetOldChanges()).toBe(4);
    expect(h.store.commands.find(userId, "purge")).toBeNull();
    expect(h.store.commands.find(userId, "add recent")).not.toBeNull();
    expect(idsSince(early)).toStrictEqual([true, "kept", "recent"]);
    expect(idsSince(late)).toStrictEqual([false, "recent"]);
    expect(h.workspace.upkeep.forgetOldChanges()).toBe(0);
  });

  it("purges trash older than 30 days", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const inbox = await Requests.inboxId(h, cookie);
    await h.send(
      "POST",
      "/api/sync/commands",
      {
        commands: [
          {
            id: "c1",
            type: "put",
            target: { kind: "task", value: Requests.task(inbox) },
          },
          {
            id: "c2",
            type: "put",
            target: {
              kind: "task",
              value: Requests.task(inbox, { id: "t2", parentId: "t1" }),
            },
          },
          {
            id: "c3",
            type: "delete",
            at: Requests.t,
            kind: "task",
            entityId: "t1",
          },
        ],
      },
      cookie,
    );
    const userId = h.store.users.ids()[0] ?? "";
    expect(h.workspace.upkeep.purgeExpiredTrash()).toBe(0);
    h.clock.advance(31 * 24 * 60 * 60 * 1000);
    expect(h.workspace.upkeep.purgeExpiredTrash()).toBe(1);
    expect(h.workspace.state(userId).task.size).toBe(0);
  });

  it("reloads state from storage after the cache is dropped", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const inbox = await Requests.inboxId(h, cookie);
    await h.send(
      "POST",
      "/api/sync/commands",
      {
        commands: [
          {
            id: "c1",
            type: "put",
            target: { kind: "task", value: Requests.task(inbox) },
          },
        ],
      },
      cookie,
    );
    const userId = h.store.users.ids()[0] ?? "";
    h.workspace.invalidate();
    expect(h.workspace.state(userId).task.get("t1")?.title).toBe("Buy milk");
  });
});

describe("web app", () => {
  it("serves static files and falls back to index.html", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "waymark-web-"));
    writeFileSync(
      path.join(dir, "index.html"),
      "<!doctype html><title>Waymark</title>",
    );
    const h = Harness.open({ webDir: dir });
    const page = await h.app.request("/today");
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("<title>Waymark</title>");
    expect(page.headers.get("content-security-policy")).toContain(
      "default-src 'self'",
    );
    // A script of an earlier version is not a page.
    expect((await h.app.request("/assets/old.js")).status).toBe(404);
  });
});

/** A file on its way to the server. */
interface Upload {
  readonly name: string;
  readonly type: string;
  readonly bytes: Uint8Array;
}

/** Makes what these tests send, and reads what comes back. */
class Requests {
  static readonly t = "2026-12-17T09:00:00.000Z";

  /** A task with defaults, in the given project. */
  static task(
    projectId: string,
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      id: "t1",
      title: "Buy milk",
      description: "",
      projectId,
      sectionId: null,
      parentId: null,
      order: "V",
      priority: 4,
      labels: [],
      due: null,
      deadline: null,
      durationMinutes: null,
      uncompletable: false,
      completedAt: null,
      completionCount: 0,
      collapsed: false,
      createdAt: Requests.t,
      updatedAt: Requests.t,
      deletedAt: null,
      ...overrides,
    };
  }

  /** Read a JSON response as a loose record for assertions. */
  static async json(response: Response): Promise<Record<string, unknown>> {
    return Harness.json<Record<string, unknown>>(response);
  }

  /** The Inbox id from a fresh workspace. */
  static async inboxId(h: Harness, cookie: string): Promise<string> {
    const { changes } = await Harness.json<{
      changes: {
        kind: string;
        id: string;
        entity: { isInbox?: boolean };
      }[];
    }>(await h.send("GET", "/api/sync/changes?since=0", undefined, cookie));
    return changes.find((change) => change.entity.isInbox === true)?.id ?? "";
  }

  /** The query part that says a device has seen a revision of this server. */
  static seen(h: Harness, rev: number): string {
    return `since=${String(rev)}&epoch=${h.workspace.epoch()}`;
  }

  /** A comment on task t1 with defaults. */
  static comment(
    overrides: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      id: "k1",
      taskId: "t1",
      projectId: null,
      body: "Call first",
      attachments: [],
      createdAt: Requests.t,
      updatedAt: Requests.t,
      deletedAt: null,
      ...overrides,
    };
  }

  /** Upload bytes as a file and return the response. */
  static async upload(
    h: Harness,
    cookie: string,
    { name, type, bytes }: Upload,
  ): Promise<Response> {
    return h.app.request("/api/files", {
      method: "POST",
      headers: {
        "x-waymark-client": "test",
        "x-file-name": encodeURIComponent(name),
        "content-type": type,
        cookie,
      },
      body: bytes,
    });
  }
}

describe("comments and files", () => {
  it("keeps comments with their task through trash, restore, and purge", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const inbox = await Requests.inboxId(h, cookie);
    const put = (id: string, kind: string, value: unknown): unknown => ({
      id,
      type: "put",
      target: { kind, value },
    });
    const body = await Requests.json(
      await h.send(
        "POST",
        "/api/sync/commands",
        {
          commands: [
            put("c1", "task", Requests.task(inbox)),
            put("c2", "comment", Requests.comment()),
            put(
              "c3",
              "comment",
              Requests.comment({ id: "k2", taskId: "missing" }),
            ),
            put(
              "c6",
              "comment",
              Requests.comment({ id: "k5", taskId: null, projectId: inbox }),
            ),
          ],
        },
        cookie,
      ),
    );
    expect(body["results"]).toMatchObject([
      { status: "applied" },
      { status: "applied" },
      { status: "rejected" },
      { status: "applied" },
    ]);
    for (const invalid of [
      Requests.comment({ id: "k3", body: " " }),
      Requests.comment({ id: "k4", projectId: inbox }),
    ]) {
      const refused = await h.send(
        "POST",
        "/api/sync/commands",
        { commands: [put("c9", "comment", invalid)] },
        cookie,
      );
      expect(await Requests.json(refused)).toMatchObject({
        results: [{ id: "c9", status: "rejected" }],
      });
    }
    const userId = h.store.users.ids()[0] ?? "";
    await h.send(
      "POST",
      "/api/sync/commands",
      {
        commands: [
          {
            id: "d1",
            type: "delete",
            at: Requests.t,
            kind: "task",
            entityId: "t1",
          },
        ],
      },
      cookie,
    );
    expect(h.workspace.state(userId).comment.get("k1")?.deletedAt).toBe(
      Requests.t,
    );
    await h.send(
      "POST",
      "/api/sync/commands",
      {
        commands: [
          {
            id: "d2",
            type: "restore",
            at: Requests.t,
            kind: "task",
            entityId: "t1",
          },
        ],
      },
      cookie,
    );
    expect(h.workspace.state(userId).comment.get("k1")?.deletedAt).toBeNull();
    await h.send(
      "POST",
      "/api/sync/commands",
      { commands: [{ id: "d3", type: "purge", kind: "task", entityId: "t1" }] },
      cookie,
    );
    expect([...h.workspace.state(userId).comment.keys()]).toStrictEqual(["k5"]);
  });

  it("stores a file and serves it only to its owner, safely", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const response = await Requests.upload(h, cookie, {
      name: "plan ü.png",
      type: "image/png",
      bytes: new Uint8Array([1, 2, 3]),
    });
    expect(response.status).toBe(200);
    const { attachment } = await Harness.json<{
      attachment: { id: string; name: string; type: string; size: number };
    }>(response);
    expect(attachment).toMatchObject({
      name: "plan ü.png",
      type: "image/png",
      size: 3,
    });
    const image = await h.app.request(`/api/files/${attachment.id}`, {
      headers: { cookie },
    });
    expect(image.headers.get("content-type")).toBe("image/png");
    expect(image.headers.get("content-disposition")).toBe(
      "inline; filename*=UTF-8''plan%20%C3%BC.png",
    );
    expect(new Uint8Array(await image.arrayBuffer())).toStrictEqual(
      new Uint8Array([1, 2, 3]),
    );
    const page = await Requests.upload(h, cookie, {
      name: "a/b.html",
      type: "text/html",
      bytes: new Uint8Array([60]),
    });
    const pageId = (
      await Harness.json<{ attachment: { id: string; name: string } }>(page)
    ).attachment;
    expect(pageId.name).toBe("ab.html");
    const served = await h.app.request(`/api/files/${pageId.id}`, {
      headers: { cookie },
    });
    expect(served.headers.get("content-type")).toBe("application/octet-stream");
    expect(served.headers.get("content-disposition")).toMatch(/^attachment;/);
    const etag = image.headers.get("etag") ?? "";
    expect(image.headers.get("cache-control")).toBe("private, no-cache");
    const again = await h.app.request(`/api/files/${attachment.id}`, {
      headers: { cookie, "if-none-match": etag },
    });
    expect(again.status).toBe(304);
    expect((await h.app.request(`/api/files/${attachment.id}`)).status).toBe(
      401,
    );
    expect(
      (await h.app.request("/api/files/nope", { headers: { cookie } })).status,
    ).toBe(404);
  });

  it("refuses empty, unnamed, and badly named uploads", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    expect(
      (
        await Requests.upload(h, cookie, {
          name: "a.txt",
          type: "text/plain",
          bytes: new Uint8Array(),
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await Requests.upload(h, cookie, {
          name: "",
          type: "text/plain",
          bytes: new Uint8Array([1]),
        })
      ).status,
    ).toBe(400);
    const bad = await h.app.request("/api/files", {
      method: "POST",
      headers: {
        "x-waymark-client": "test",
        "x-file-name": "%E0%A4%A",
        cookie,
      },
      body: new Uint8Array([1]),
    });
    expect(bad.status).toBe(400);
    const odd = await Requests.upload(h, cookie, {
      name: "x",
      type: "not a type",
      bytes: new Uint8Array([1]),
    });
    expect(
      (await Harness.json<{ attachment: { type: string } }>(odd)).attachment
        .type,
    ).toBe("application/octet-stream");
  });

  it("removes files no comment points at after a day", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const inbox = await Requests.inboxId(h, cookie);
    const kept = (
      await Harness.json<{
        attachment: { id: string; name: string; type: string; size: number };
      }>(
        await Requests.upload(h, cookie, {
          name: "kept.txt",
          type: "text/plain",
          bytes: new Uint8Array([1]),
        }),
      )
    ).attachment;
    await Requests.upload(h, cookie, {
      name: "dropped.txt",
      type: "text/plain",
      bytes: new Uint8Array([2]),
    });
    await h.send(
      "POST",
      "/api/sync/commands",
      {
        commands: [
          {
            id: "c1",
            type: "put",
            target: {
              kind: "comment",
              value: Requests.comment({
                taskId: null,
                projectId: inbox,
                body: "",
                attachments: [kept],
              }),
            },
          },
        ],
      },
      cookie,
    );
    const userId = h.store.users.ids()[0] ?? "";
    const inUse = h.workspace.attachments.idsInUse();
    expect(await h.files.removeUnused(inUse)).toBe(0);
    h.clock.advance(25 * 60 * 60 * 1000);
    expect(await h.files.removeUnused(inUse)).toBe(1);
    expect((await h.files.open(userId, kept.id)).bytes).toStrictEqual(
      new Uint8Array([1]),
    );
  });
});
