/** @file End-to-end tests of the HTTP API over an in-memory store. */

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Command } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import { harness, send, sessionCookie, signedIn } from "./harness.ts";

const T = "2026-12-17T09:00:00.000Z";

/** A task with defaults, in the given project. */
function task(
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
    createdAt: T,
    updatedAt: T,
    deletedAt: null,
    ...overrides,
  };
}

/** Read a JSON response as a loose record for assertions. */
async function json(response: Response): Promise<Record<string, unknown>> {
  const value: unknown = await response.json();
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

/** The Inbox id from a fresh workspace. */
async function inboxId(
  h: ReturnType<typeof harness>,
  cookie: string,
): Promise<string> {
  const body = await json(
    await send(h, "GET", "/api/sync/changes?since=0", undefined, cookie),
  );
  const changes = body["changes"] as {
    kind: string;
    id: string;
    entity: { isInbox?: boolean };
  }[];
  return changes.find((change) => change.entity.isInbox === true)?.id ?? "";
}

/** The query part that says a device has seen a revision of this server. */
function seen(h: ReturnType<typeof harness>, rev: number): string {
  return `since=${String(rev)}&epoch=${h.workspace.epoch()}`;
}

describe("setup and sign-in", () => {
  it("reports health", async () => {
    const response = await send(harness(), "GET", "/api/health");
    expect(await json(response)).toStrictEqual({
      status: "ok",
      version: "test",
    });
  });

  it("asks for setup on a new server, then creates the owner and an Inbox", async () => {
    const h = harness();
    expect(await json(await send(h, "GET", "/api/session"))).toStrictEqual({
      setupRequired: true,
      resetsByEmail: false,
      user: null,
      expiresAt: null,
    });
    const cookie = await signedIn(h);
    expect(cookie).toMatch(/^waymark_session=/);
    const session = await json(
      await send(h, "GET", "/api/session", undefined, cookie),
    );
    expect(session).toMatchObject({
      setupRequired: false,
      user: { name: "Mika" },
    });
    expect(await inboxId(h, cookie)).not.toBe("");
  });

  it("refuses a second setup", async () => {
    const h = harness();
    await signedIn(h);
    const response = await send(h, "POST", "/api/setup", {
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
    expect((await send(harness(), "POST", "/api/setup", body)).status).toBe(
      status,
    );
  });

  it("rejects a body that is not JSON", async () => {
    const h = harness();
    const response = await h.app.request("/api/setup", {
      method: "POST",
      headers: { "x-waymark-client": "test" },
      body: "not json",
    });
    expect(response.status).toBe(400);
  });

  it("signs in with the right password and refuses the wrong one", async () => {
    const h = harness();
    await signedIn(h);
    const wrong = await send(h, "POST", "/api/sign-in", {
      name: "mika",
      password: "wrong password!",
    });
    expect(wrong.status).toBe(401);
    const right = await send(h, "POST", "/api/sign-in", {
      name: "mika",
      password: "correct horse battery",
    });
    expect(right.status).toBe(200);
    expect(sessionCookie(right)).toMatch(/^waymark_session=/);
  });

  it("makes each try after five wrong ones wait", async () => {
    const h = harness();
    await signedIn(h);
    for (let attempt = 0; attempt < 5; attempt++) {
      await send(h, "POST", "/api/sign-in", {
        name: "Mika",
        password: "nope nope nope",
      });
    }
    const blocked = await send(h, "POST", "/api/sign-in", {
      name: "Mika",
      password: "correct horse battery",
    });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("30");
    expect(JSON.stringify(await json(blocked))).toContain(
      "try again in 30 seconds",
    );
    h.clock.advance(30 * 1000);
    const allowed = await send(h, "POST", "/api/sign-in", {
      name: "Mika",
      password: "correct horse battery",
    });
    expect(allowed.status).toBe(200);
  });

  it("does not let a made-up forwarding header start the count again", async () => {
    const h = harness();
    await signedIn(h);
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
    const h = harness();
    const cookie = await signedIn(h);
    await send(h, "POST", "/api/sign-out", {}, cookie);
    expect(
      (await send(h, "GET", "/api/sync/changes", undefined, cookie)).status,
    ).toBe(401);
  });

  it("expires sessions after 30 days", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    h.clock.advance(31 * 24 * 60 * 60 * 1000);
    expect(
      (await send(h, "GET", "/api/sync/changes", undefined, cookie)).status,
    ).toBe(401);
  });

  it("requires the client header on writes", async () => {
    const h = harness();
    const response = await h.app.request("/api/setup", {
      method: "POST",
      body: "{}",
    });
    expect(response.status).toBe(403);
  });

  it("answers unknown API routes with 404", async () => {
    expect((await send(harness(), "GET", "/api/nope")).status).toBe(404);
  });
});

describe("sync", () => {
  it("applies commands and returns the changes since the client's revision", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const inbox = await inboxId(h, cookie);
    const response = await send(
      h,
      "POST",
      `/api/sync/commands?${seen(h, 1)}`,
      {
        commands: [
          {
            id: "c1",
            type: "put",
            target: { kind: "task", value: task(inbox) },
          },
        ],
      },
      cookie,
    );
    const body = await json(response);
    expect(body["results"]).toStrictEqual([
      { id: "c1", status: "applied", error: null },
    ]);
    expect(body["rev"]).toBe(2);
    expect(body["changes"]).toStrictEqual([
      expect.objectContaining({ kind: "task", id: "t1", rev: 2 }),
    ]);
  });

  it("reports rejected commands without failing the batch", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const inbox = await inboxId(h, cookie);
    const body = await json(
      await send(
        h,
        "POST",
        "/api/sync/commands",
        {
          commands: [
            {
              id: "bad",
              type: "put",
              target: { kind: "task", value: task("missing") },
            },
            {
              id: "good",
              type: "put",
              target: { kind: "task", value: task(inbox) },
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
    const h = harness();
    const cookie = await signedIn(h);
    const inbox = await inboxId(h, cookie);
    const batch = {
      commands: [
        { id: "c1", type: "put", target: { kind: "task", value: task(inbox) } },
      ],
    };
    await send(h, "POST", "/api/sync/commands", batch, cookie);
    const retry = await json(
      await send(h, "POST", `/api/sync/commands?${seen(h, 2)}`, batch, cookie),
    );
    expect(retry).toMatchObject({
      rev: 2,
      changes: [],
      results: [{ status: "applied" }],
    });
  });

  it("rejects malformed batches with the failing index", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const response = await send(
      h,
      "POST",
      "/api/sync/commands",
      { commands: [{ type: "boom" }] },
      cookie,
    );
    expect(response.status).toBe(400);
    expect(JSON.stringify(await json(response))).toContain(
      "Command 0 is invalid",
    );
    expect(
      (await send(h, "POST", "/api/sync/commands", { nope: 1 }, cookie)).status,
    ).toBe(400);
    expect(
      (await send(h, "GET", "/api/sync/changes?since=-1", undefined, cookie))
        .status,
    ).toBe(400);
  });

  it("tells a client ahead of the server to reload everything", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const body = await json(
      await send(h, "GET", "/api/sync/changes?since=99", undefined, cookie),
    );
    expect(body).toMatchObject({ rev: 1, reset: true });
    expect(body["changes"]).toHaveLength(1);
  });

  it("tells a client of another epoch to reload everything", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const since = async (epoch: string): Promise<Record<string, unknown>> =>
      json(
        await send(
          h,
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
    const h = harness();
    const cookie = await signedIn(h);
    const userId = h.store.userIds()[0] ?? "";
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
    const h = harness();
    const cookie = await signedIn(h);
    const value = task(await inboxId(h, cookie));
    const body = {
      commands: [{ id: "c1", type: "put", target: { kind: "task", value } }],
    };
    const post = async (query: string): Promise<Record<string, unknown>> =>
      json(await send(h, "POST", `/api/sync/commands?${query}`, body, cookie));
    expect(await post("since=1&epoch=old")).toMatchObject({
      results: [],
      reset: true,
      rev: 1,
    });
    expect(await post(seen(h, 1))).toMatchObject({
      results: [{ id: "c1", status: "applied" }],
      rev: 2,
    });
  });

  it("rejects an invalid command without holding up the others", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const inbox = await inboxId(h, cookie);
    const put = (id: string, changes: Record<string, unknown>): unknown => ({
      id,
      type: "put",
      target: { kind: "task", value: task(inbox, { ...changes, id }) },
    });
    const body = await json(
      await send(
        h,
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
    const h = harness();
    const cookie = await signedIn(h);
    const userId = h.store.userIds()[0] ?? "";
    const due = {
      date: "2026-02-30",
      time: "09:00",
      recurrence: null,
      text: "",
    };
    const value = task(await inboxId(h, cookie), {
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
      h.store.putEntity(userId, { kind: "task", id, rev: 1, data }, T);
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
    const h = harness();
    const cookie = await signedIn(h);
    const response = await h.app.request("/api/sync/changes?since=0", {
      headers: { cookie, "x-waymark-client": "web" },
    });
    expect(response.status).toBe(409);
  });

  it("does not apply changes from a device that has not seen this run of revisions", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const body = await json(
      await send(
        h,
        "POST",
        "/api/sync/commands?since=3",
        {
          commands: [
            {
              id: "a",
              type: "put",
              target: { kind: "task", value: task("x") },
            },
          ],
        },
        cookie,
      ),
    );
    expect(body).toMatchObject({ results: [], reset: true });
  });

  it("returns tombstones for purged entities", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const inbox = await inboxId(h, cookie);
    await send(
      h,
      "POST",
      "/api/sync/commands",
      {
        commands: [
          {
            id: "c1",
            type: "put",
            target: { kind: "task", value: task(inbox) },
          },
          { id: "c2", type: "purge", kind: "task", entityId: "t1" },
        ],
      },
      cookie,
    );
    const body = await json(
      await send(
        h,
        "GET",
        `/api/sync/changes?${seen(h, 2)}`,
        undefined,
        cookie,
      ),
    );
    expect(body["changes"]).toStrictEqual([
      { kind: "task", id: "t1", entity: null, rev: 3 },
    ]);
  });

  it("forgets changes and removals after a year, and lets devices from before start afresh", async () => {
    const h = harness();
    await signedIn(h);
    const userId = h.store.userIds()[0] ?? "";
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
    expect(h.workspace.forgetOldChanges()).toBe(0);
    h.workspace.apply(userId, [label("recent")]);
    h.clock.advance(2 * 24 * 60 * 60 * 1000);
    expect(h.workspace.forgetOldChanges()).toBe(4);
    expect(h.store.findCommand(userId, "purge")).toBeNull();
    expect(h.store.findCommand(userId, "add recent")).not.toBeNull();
    expect(idsSince(early)).toStrictEqual([true, "kept", "recent"]);
    expect(idsSince(late)).toStrictEqual([false, "recent"]);
    expect(h.workspace.forgetOldChanges()).toBe(0);
  });

  it("purges trash older than 30 days", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const inbox = await inboxId(h, cookie);
    await send(
      h,
      "POST",
      "/api/sync/commands",
      {
        commands: [
          {
            id: "c1",
            type: "put",
            target: { kind: "task", value: task(inbox) },
          },
          {
            id: "c2",
            type: "put",
            target: {
              kind: "task",
              value: task(inbox, { id: "t2", parentId: "t1" }),
            },
          },
          { id: "c3", type: "delete", at: T, kind: "task", entityId: "t1" },
        ],
      },
      cookie,
    );
    const userId = h.store.userIds()[0] ?? "";
    expect(h.workspace.purgeExpiredTrash()).toBe(0);
    h.clock.advance(31 * 24 * 60 * 60 * 1000);
    expect(h.workspace.purgeExpiredTrash()).toBe(1);
    expect(h.workspace.state(userId).task.size).toBe(0);
  });

  it("reloads state from storage after the cache is dropped", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const inbox = await inboxId(h, cookie);
    await send(
      h,
      "POST",
      "/api/sync/commands",
      {
        commands: [
          {
            id: "c1",
            type: "put",
            target: { kind: "task", value: task(inbox) },
          },
        ],
      },
      cookie,
    );
    const userId = h.store.userIds()[0] ?? "";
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
    const h = harness(dir);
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

/** A comment on task t1 with defaults. */
function comment(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: "k1",
    taskId: "t1",
    projectId: null,
    body: "Call first",
    attachments: [],
    createdAt: T,
    updatedAt: T,
    deletedAt: null,
    ...overrides,
  };
}

/** Upload bytes as a file and return the response. */
async function upload(
  h: ReturnType<typeof harness>,
  cookie: string,
  name: string,
  type: string,
  bytes: Uint8Array,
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

describe("comments and files", () => {
  it("keeps comments with their task through trash, restore, and purge", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const inbox = await inboxId(h, cookie);
    const put = (id: string, kind: string, value: unknown): unknown => ({
      id,
      type: "put",
      target: { kind, value },
    });
    const body = await json(
      await send(
        h,
        "POST",
        "/api/sync/commands",
        {
          commands: [
            put("c1", "task", task(inbox)),
            put("c2", "comment", comment()),
            put("c3", "comment", comment({ id: "k2", taskId: "missing" })),
            put(
              "c6",
              "comment",
              comment({ id: "k5", taskId: null, projectId: inbox }),
            ),
          ],
        },
        cookie,
      ),
    );
    expect(
      (body["results"] as { status: string }[]).map((r) => r.status),
    ).toStrictEqual(["applied", "applied", "rejected", "applied"]);
    for (const invalid of [
      comment({ id: "k3", body: " " }),
      comment({ id: "k4", projectId: inbox }),
    ]) {
      const refused = await send(
        h,
        "POST",
        "/api/sync/commands",
        { commands: [put("c9", "comment", invalid)] },
        cookie,
      );
      expect(await json(refused)).toMatchObject({
        results: [{ id: "c9", status: "rejected" }],
      });
    }
    const userId = h.store.userIds()[0] ?? "";
    await send(
      h,
      "POST",
      "/api/sync/commands",
      {
        commands: [
          { id: "d1", type: "delete", at: T, kind: "task", entityId: "t1" },
        ],
      },
      cookie,
    );
    expect(h.workspace.state(userId).comment.get("k1")?.deletedAt).toBe(T);
    await send(
      h,
      "POST",
      "/api/sync/commands",
      {
        commands: [
          { id: "d2", type: "restore", at: T, kind: "task", entityId: "t1" },
        ],
      },
      cookie,
    );
    expect(h.workspace.state(userId).comment.get("k1")?.deletedAt).toBeNull();
    await send(
      h,
      "POST",
      "/api/sync/commands",
      { commands: [{ id: "d3", type: "purge", kind: "task", entityId: "t1" }] },
      cookie,
    );
    expect([...h.workspace.state(userId).comment.keys()]).toStrictEqual(["k5"]);
  });

  it("stores a file and serves it only to its owner, safely", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const response = await upload(
      h,
      cookie,
      "plan ü.png",
      "image/png",
      new Uint8Array([1, 2, 3]),
    );
    expect(response.status).toBe(200);
    const { attachment } = (await response.json()) as {
      attachment: { id: string; name: string; type: string; size: number };
    };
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
    const page = await upload(
      h,
      cookie,
      "a/b.html",
      "text/html",
      new Uint8Array([60]),
    );
    const pageId = (
      (await page.json()) as { attachment: { id: string; name: string } }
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
    const h = harness();
    const cookie = await signedIn(h);
    expect(
      (await upload(h, cookie, "a.txt", "text/plain", new Uint8Array())).status,
    ).toBe(400);
    expect(
      (await upload(h, cookie, "", "text/plain", new Uint8Array([1]))).status,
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
    const odd = await upload(h, cookie, "x", "not a type", new Uint8Array([1]));
    expect(
      ((await odd.json()) as { attachment: { type: string } }).attachment.type,
    ).toBe("application/octet-stream");
  });

  it("removes files no comment points at after a day", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const inbox = await inboxId(h, cookie);
    const kept = (
      (await (
        await upload(h, cookie, "kept.txt", "text/plain", new Uint8Array([1]))
      ).json()) as {
        attachment: { id: string; name: string; type: string; size: number };
      }
    ).attachment;
    await upload(h, cookie, "dropped.txt", "text/plain", new Uint8Array([2]));
    await send(
      h,
      "POST",
      "/api/sync/commands",
      {
        commands: [
          {
            id: "c1",
            type: "put",
            target: {
              kind: "comment",
              value: comment({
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
    const userId = h.store.userIds()[0] ?? "";
    const inUse = h.workspace.filesInUse();
    expect(await h.files.removeUnused(inUse)).toBe(0);
    h.clock.advance(25 * 60 * 60 * 1000);
    expect(await h.files.removeUnused(inUse)).toBe(1);
    expect((await h.files.open(userId, kept.id)).bytes).toStrictEqual(
      new Uint8Array([1]),
    );
  });
});
