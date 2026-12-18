/** @file End-to-end tests of the HTTP API over an in-memory store. */

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { harness, send, sessionCookie, signedIn } from "./harness.js";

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

describe("setup and sign-in", () => {
  it("reports health", async () => {
    const response = await send(harness(), "GET", "/api/health");
    expect(await json(response)).toEqual({ status: "ok", version: "test" });
  });

  it("asks for setup on a new server, then creates the owner and an Inbox", async () => {
    const h = harness();
    expect(await json(await send(h, "GET", "/api/session"))).toEqual({
      setupRequired: true,
      user: null,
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

  it("throttles repeated failures for 15 minutes", async () => {
    const h = harness();
    await signedIn(h);
    for (let attempt = 0; attempt < 10; attempt++) {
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
    h.clock.advance(16 * 60 * 1000);
    const allowed = await send(h, "POST", "/api/sign-in", {
      name: "Mika",
      password: "correct horse battery",
    });
    expect(allowed.status).toBe(200);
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
      "/api/sync/commands?since=1",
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
    expect(body["results"]).toEqual([
      { id: "c1", status: "applied", error: null },
    ]);
    expect(body["rev"]).toBe(2);
    expect(body["changes"]).toEqual([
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
    expect(body["results"]).toEqual([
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
      await send(h, "POST", "/api/sync/commands?since=2", batch, cookie),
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
      { commands: [{ id: "c1", type: "boom" }] },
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
      await send(h, "GET", "/api/sync/changes?since=2", undefined, cookie),
    );
    expect(body["changes"]).toEqual([
      { kind: "task", id: "t1", entity: null, rev: 3 },
    ]);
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
  });
});
