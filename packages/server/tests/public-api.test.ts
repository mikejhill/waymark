/** @file Tests for the public API: tokens, every operation, and the document that describes them. */

import assert from "node:assert/strict";

import { describe, expect, it } from "vitest";

import server from "../package.json" with { type: "json" };
import { OpenApiWriter } from "../src/api/openapi.ts";
import { API_PATH } from "../src/api/routes.ts";
import { ApiSchemas } from "../src/api/schemas.ts";
import { TaskInput } from "../src/api/task-input.ts";
import { ApiViews } from "../src/api/views.ts";
import { HistoryService } from "../src/history/index.ts";
import { TokenScopes, TokenService } from "../src/tokens/index.ts";
import { Harness } from "./harness.ts";
import { Group, Made } from "./sharing-fixtures.ts";

/** A value decoded from a response. */
type Json = Record<string, unknown>;

/** The page shape of every list. */
interface PageJson {
  readonly items: readonly Json[];
  readonly nextCursor: string | null;
}

/** Calls the API with one token. */
class Client {
  readonly #h: Harness;
  readonly #token: string;

  constructor(h: Harness, secret: string) {
    this.#h = h;
    this.#token = secret;
  }

  /** Send a request. */
  send(method: string, path: string, body?: unknown): Promise<Response> {
    return Promise.resolve(
      this.#h.app.request(`/api/v1${path}`, {
        method,
        headers: {
          authorization: `Bearer ${this.#token}`,
          "content-type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  }

  /** Send a form. */
  form(path: string, form: FormData): Promise<Response> {
    return Promise.resolve(
      this.#h.app.request(`/api/v1${path}`, {
        method: "POST",
        headers: { authorization: `Bearer ${this.#token}` },
        body: form,
      }),
    );
  }

  /** Send a request that must work, and decode the answer. */
  async ok(method: string, path: string, body?: unknown): Promise<Json> {
    const response = await this.send(method, path, body);
    const json = await Harness.json<Json>(response);
    if (!response.ok) {
      throw new Error(`${method} ${path}: ${JSON.stringify(json)}`);
    }
    return json;
  }

  /** Send a request that must fail; returns the status and message. */
  async fails(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<[number, string]> {
    const response = await this.send(method, path, body);
    const { error } = await Harness.json<{ error: { message: string } }>(
      response,
    );
    return [response.status, error.message];
  }

  /** Read one page of a list. */
  async page(path: string): Promise<PageJson> {
    const response = await this.send("GET", path);
    assert.equal(response.status, 200);
    return Harness.json<PageJson>(response);
  }

  /** The titles or names in a list. */
  async names(path: string): Promise<unknown[]> {
    const { items } = await this.page(path);
    return items.map((item) => item["title"] ?? item["name"] ?? item["body"]);
  }
}

/** Acts as another program with a token. */
class Programs {
  /** Make a token as a signed-in user. */
  static async token(
    h: Harness,
    cookie: string,
    scopes: readonly string[] = [...TokenScopes.all.keys()],
  ): Promise<string> {
    const response = await h.send(
      "POST",
      "/api/tokens",
      {
        name:
          scopes.length === TokenScopes.all.size ? "Script" : scopes.join(" "),
        scopes,
      },
      cookie,
    );
    return (await Harness.json<{ secret: string }>(response)).secret;
  }

  /** A server with an owner, and a client that may write. */
  static async connected(): Promise<{
    h: Harness;
    cookie: string;
    api: Client;
  }> {
    const h = Harness.open();
    const cookie = await h.signIn();
    return { h, cookie, api: new Client(h, await Programs.token(h, cookie)) };
  }

  /** The id in an answer. */
  static idOf(json: Json): string {
    return String(json["id"]);
  }
}

describe("tokens", () => {
  it("are listed without their secret, with when they were last used", async () => {
    const { h, cookie, api } = await Programs.connected();
    await api.ok("GET", "/user");
    const list = await (
      await h.send("GET", "/api/tokens", undefined, cookie)
    ).json();
    expect(list).toStrictEqual({
      tokens: [
        {
          id: expect.any(String) as unknown,
          name: "Script",
          scopes: [...TokenScopes.all.keys()],
          createdAt: "2026-12-17T09:00:00.000Z",
          lastUsedAt: "2026-12-17T09:00:00.000Z",
          expiresAt: "2027-03-17T09:00:00.000Z",
        },
      ],
    });
  });

  it("stop working when they are revoked", async () => {
    const { h, cookie, api } = await Programs.connected();
    const id = h.store.tokens.of(h.store.users.all()[0]?.id ?? "")[0]?.id;
    await h.send("POST", "/api/tokens/revoke", { id }, cookie);
    expect((await api.send("GET", "/user")).status).toBe(401);
  });

  it("cannot have the name of another one", async () => {
    const { h, cookie } = await Programs.connected();
    const make = async (name: string): Promise<number> =>
      (
        await h.send(
          "POST",
          "/api/tokens",
          { name, scopes: ["tasks:read", "projects:read"] },
          cookie,
        )
      ).status;
    await expect(make(" Script ")).resolves.toBe(409);
    await expect(make("Other")).resolves.toBe(200);
  });

  it("get a name of their own when none is given", async () => {
    const { h, cookie } = await Programs.connected();
    for (const body of [{}, { name: " " }, {}]) {
      await h.send(
        "POST",
        "/api/tokens",
        { ...body, scopes: ["tasks:read", "projects:read"] },
        cookie,
      );
    }
    const userId = h.store.users.all()[0]?.id ?? "";
    expect(h.store.tokens.of(userId).map(({ name }) => name)).toStrictEqual([
      "Script",
      "Token 1",
      "Token 2",
      "Token 3",
    ]);
  });

  it("can be given another secret, which ends the earlier one and starts their time anew", async () => {
    const { h, cookie, api } = await Programs.connected();
    const userId = h.store.users.all()[0]?.id ?? "";
    const [before] = h.store.tokens.of(userId);
    h.clock.advance(24 * 60 * 60 * 1000);
    await h.send(
      "POST",
      "/api/account/confirm",
      { password: "correct horse battery" },
      cookie,
    );
    const response = await h.send(
      "POST",
      "/api/tokens/rotate",
      { id: before?.id },
      cookie,
    );
    const { secret } = await Harness.json<{ secret: string }>(response);
    expect((await api.send("GET", "/user")).status).toBe(401);
    expect((await new Client(h, secret).send("GET", "/user")).status).toBe(200);
    expect(h.store.tokens.of(userId)).toMatchObject([
      {
        ...before,
        createdAt: expect.any(String) as unknown,
        lastUsedAt: expect.any(String) as unknown,
        expiresAt: "2027-03-18T09:00:00.000Z",
      },
    ]);
  });

  it("have no other secret for someone else's, or for one that is gone", async () => {
    const { h, cookie } = await Programs.connected();
    const response = await h.send(
      "POST",
      "/api/tokens/rotate",
      { id: "other" },
      cookie,
    );
    expect(response.status).toBe(404);
  });

  it("are needed, and are not a session", async () => {
    const { h, cookie } = await Programs.connected();
    const withCookie = await h.app.request("/api/v1/user", {
      headers: { cookie },
    });
    expect(withCookie.status).toBe(401);
    expect((await new Client(h, "").send("GET", "/user")).status).toBe(401);
    expect((await h.send("GET", "/api/tokens")).status).toBe(401);
  });

  it("can be limited to reading", async () => {
    const { h, cookie } = await Programs.connected();
    const reader = new Client(
      h,
      await Programs.token(h, cookie, ["tasks:read", "projects:read"]),
    );
    expect(await reader.names("/projects")).toStrictEqual(["Inbox"]);
    expect(await reader.fails("POST", "/tasks", { title: "No" })).toStrictEqual(
      [403, expect.stringContaining("the scope tasks:write")],
    );
  });

  it("do what their scopes allow, and nothing else", async () => {
    const { h, cookie, api } = await Programs.connected();
    const only = new Client(
      h,
      await Programs.token(h, cookie, ["tasks:write"]),
    );
    const task = await only.ok("POST", "/tasks", { title: "Oil the gate" });
    // It may not read, so it learns nothing of the task it names.
    const id = Programs.idOf(task);
    expect(task).toStrictEqual({ id });
    expect(await only.ok("PATCH", `/tasks/${id}`, {})).toStrictEqual({ id });
    const added = await only.send("POST", "/tasks", { title: "Paint it" });
    expect(added.status).toBe(202);
    const builder = new Client(
      h,
      await Programs.token(h, cookie, ["projects:write"]),
    );
    const made = await builder.ok("POST", "/projects", { name: "Gatehouse" });
    expect(made).toStrictEqual({ id: Programs.idOf(made) });
    const refused = async (
      method: string,
      path: string,
      body?: Json,
    ): Promise<unknown> => (await only.fails(method, path, body))[0];
    expect(await refused("GET", "/tasks")).toBe(403);
    expect(await refused("GET", "/projects")).toBe(403);
    expect(await refused("POST", "/projects", { name: "No" })).toBe(403);
    expect(await refused("DELETE", `/tasks/${Programs.idOf(task)}`)).toBe(403);
    await only.ok("GET", "/user");
    // Both were made at the same moment of the test's clock, so either can be first.
    expect((await api.names("/projects")).toSorted()).toStrictEqual([
      "Gatehouse",
      "Inbox",
    ]);
  });

  it.each([
    [
      { name: "x".repeat(61), scopes: ["tasks:read", "projects:read"] },
      "Name the token",
    ],
    [
      { name: "Gauge", scopes: ["tasks:read", "projects:read"], days: 0 },
      "from 1 to 3650 days",
    ],
    [
      { name: "Gauge", scopes: ["tasks:read", "projects:read"], days: "30" },
      "days as a number",
    ],
    [{ name: "x", scopes: ["admin"] }, "The scopes are tasks:read"],
    [{ name: "x", scopes: [] }, "at least one scope"],
    [{ name: "x", scopes: "tasks:read" }, "at least one scope"],
    [{ name: "x" }, "at least one scope"],
  ])("are turned down for %j", async (body, message) => {
    const { h, cookie } = await Programs.connected();
    const response = await h.send("POST", "/api/tokens", body, cookie);
    expect(response.status).toBe(400);
    expect(JSON.stringify(await response.json())).toContain(message);
  });
});

describe("tasks", () => {
  it("are added from a line, in the user's time zone", async () => {
    const { h, cookie, api } = await Programs.connected();
    // It is still December 16 in Honolulu.
    const at = h.clock.now().toISOString();
    await h.send(
      "POST",
      "/api/sync/commands",
      {
        commands: [
          {
            id: "zone",
            type: "put",
            target: {
              kind: "setting",
              value: {
                id: "timeZone",
                value: "Pacific/Honolulu",
                createdAt: at,
                updatedAt: at,
                deletedAt: null,
              },
            },
          },
        ],
      },
      cookie,
    );
    const home = await api.ok("POST", "/projects", { name: "Home" });
    const task = await api.ok("POST", "/tasks", {
      line: "Pay rent tomorrow 9am p1 #Home @bills",
    });
    expect(task).toMatchObject({
      title: "Pay rent",
      projectId: home["id"],
      priority: 1,
      labels: ["bills"],
      due: { date: "2026-12-17", time: "09:00", repeats: false },
    });
    expect(await api.ok("GET", "/user")).toMatchObject({
      name: "Mika",
      timeZone: "Pacific/Honolulu",
    });
  });

  it("are added from fields, which take a title as it is", async () => {
    const { api } = await Programs.connected();
    const project = Programs.idOf(
      await api.ok("POST", "/projects", { name: "Trip" }),
    );
    const section = Programs.idOf(
      await api.ok("POST", "/sections", { projectId: project, name: "Before" }),
    );
    const parent = await api.ok("POST", "/tasks", {
      title: "Pack tomorrow p1",
      description: "Light",
      due: "every friday 2pm-4pm",
      deadline: "2027-01-05",
      labels: ["bag"],
      priority: 2,
      sectionId: section,
    });
    expect(parent).toMatchObject({
      title: "Pack tomorrow p1",
      description: "Light",
      projectId: project,
      sectionId: section,
      priority: 2,
      deadline: "2027-01-05",
      durationMinutes: 120,
      due: { date: "2026-12-18", time: "14:00", repeats: true },
    });
    const child = await api.ok("POST", "/tasks", {
      line: "Socks",
      parentId: parent["id"],
    });
    expect(child).toMatchObject({ parentId: parent["id"], projectId: project });
  });

  it("are changed and moved, with their sub-tasks", async () => {
    const { api } = await Programs.connected();
    const project = Programs.idOf(
      await api.ok("POST", "/projects", { name: "Trip" }),
    );
    const id = Programs.idOf(
      await api.ok("POST", "/tasks", { line: "Pack today for 1h @bag" }),
    );
    const child = Programs.idOf(
      await api.ok("POST", "/tasks", { title: "Socks", parentId: id }),
    );
    const changed = await api.ok("PATCH", `/tasks/${id}`, {
      title: "Pack light",
      projectId: project,
      labels: ["travel"],
      durationMinutes: null,
    });
    expect(changed).toMatchObject({
      title: "Pack light",
      projectId: project,
      labels: ["travel"],
      durationMinutes: null,
      due: { date: "2026-12-17" },
    });
    expect(await api.ok("GET", `/tasks/${child}`)).toMatchObject({
      projectId: project,
      parentId: id,
    });
    const section = Programs.idOf(
      await api.ok("POST", "/sections", { projectId: project, name: "Later" }),
    );
    expect(
      await api.ok("PATCH", `/tasks/${child}`, {
        sectionId: section,
        due: null,
      }),
    ).toMatchObject({ sectionId: section, parentId: null, due: null });
    expect(
      await api.ok("PATCH", `/tasks/${child}`, { parentId: id }),
    ).toMatchObject({ sectionId: null, parentId: id });
    expect(
      await api.ok("PATCH", `/tasks/${child}`, { parentId: null }),
    ).toMatchObject({ parentId: null, projectId: project });
  });

  it("gain and lose single labels while the rest stay", async () => {
    const { api } = await Programs.connected();
    const id = Programs.idOf(
      await api.ok("POST", "/tasks", { line: "Pack @bag @urgent" }),
    );
    expect(
      await api.ok("PATCH", `/tasks/${id}`, {
        addLabels: ["travel", "BAG"],
        removeLabels: ["Urgent", "unknown"],
      }),
    ).toMatchObject({ labels: ["bag", "travel"] });
    expect(await api.names("/labels")).not.toContain("unknown");
    expect(
      await api.ok("PATCH", `/tasks/${id}`, { priority: 2 }),
    ).toMatchObject({ labels: ["bag", "travel"] });
    expect(
      await api.fails("PATCH", `/tasks/${id}`, {
        labels: ["a"],
        addLabels: ["b"],
      }),
    ).toStrictEqual([400, "Send either labels, or addLabels and removeLabels"]);
  });

  it("keep the labels of others as they wrote them when one is added", () => {
    const task = Made.task("t1", "team", { labels: ["TRAVEL", "Urgent"] });
    expect(
      TaskInput.labelsAfter(task, { addLabels: ["travel", "bag"] }, [
        "Travel",
        "bag",
      ]),
    ).toStrictEqual(["TRAVEL", "Urgent", "bag"]);
    expect(
      TaskInput.labelsAfter(task, { removeLabels: ["other"] }, []),
    ).toStrictEqual(["TRAVEL", "Urgent"]);
  });

  it("say where they are and how many comments they have", async () => {
    const { api } = await Programs.connected();
    const project = Programs.idOf(
      await api.ok("POST", "/projects", { name: "Trip" }),
    );
    await api.ok("POST", "/sections", { projectId: project, name: "Before" });
    const task = await api.ok("POST", "/tasks", { line: "Pack #Trip /Before" });
    expect(task).toMatchObject({
      projectName: "Trip",
      sectionName: "Before",
      assigneeName: null,
      commentCount: 0,
    });
    const taskId = Programs.idOf(task);
    for (const body of ["One", "Two"]) {
      await api.ok("POST", "/comments", { taskId, body });
    }
    const { items } = await api.page("/tasks");
    expect(items).toMatchObject([{ sectionName: "Before", commentCount: 2 }]);
  });

  it("are found by each kind of query the API describes", async () => {
    const { api } = await Programs.connected();
    const query = ApiSchemas.taskFilter.shape.query.meta()?.description ?? "";
    const examples = [...query.matchAll(/`([^`]+)`/g)].flatMap(
      ([, text = ""]) => (text.length > 1 ? [text] : []),
    );
    expect(examples.length).toBeGreaterThan(20);
    for (const example of examples) {
      await api.page(`/tasks?query=${encodeURIComponent(example)}`);
    }
    for (const line of ["A yesterday", "B in 6 days", "C in 7 days"]) {
      await api.ok("POST", "/tasks", { line });
    }
    const soon = await api.names("/tasks?query=next%207%20days");
    expect(soon.toSorted()).toStrictEqual(["A", "B"]);
  });

  it("take every date in words the API gives as an example", async () => {
    const { api } = await Programs.connected();
    const due =
      ApiSchemas.taskChanges.shape.due.unwrap().unwrap().meta()?.description ??
      "";
    const examples = [...due.matchAll(/`([^`]+)`/g)].map(([, text]) => text);
    expect(examples.length).toBeGreaterThan(5);
    for (const example of examples) {
      expect(
        await api.ok("POST", "/tasks", { title: "Pack", due: example }),
      ).toMatchObject({ due: { date: expect.any(String) as unknown } });
    }
  });

  it("are completed, reopened, and deleted", async () => {
    const { api } = await Programs.connected();
    const id = Programs.idOf(await api.ok("POST", "/tasks", { title: "Milk" }));
    const done = await api.ok("POST", `/tasks/${id}/complete`);
    expect(done["completedAt"]).toBe("2026-12-17T09:00:00.000Z");
    expect(await api.ok("POST", `/tasks/${id}/complete`)).toStrictEqual(done);
    expect(await api.names("/tasks")).toStrictEqual([]);
    expect(await api.names("/tasks?status=completed")).toStrictEqual(["Milk"]);
    expect(await api.ok("POST", `/tasks/${id}/reopen`)).toMatchObject({
      completedAt: null,
    });
    expect((await api.send("DELETE", `/tasks/${id}`)).status).toBe(204);
    expect(await api.fails("GET", `/tasks/${id}`)).toStrictEqual([
      404,
      "No such task",
    ]);
    const repeating = Programs.idOf(
      await api.ok("POST", "/tasks", { line: "Water every day" }),
    );
    expect(await api.ok("POST", `/tasks/${repeating}/complete`)).toMatchObject({
      completedAt: null,
      due: { date: "2026-12-18" },
    });
  });

  it("are completed as of an earlier day, from which a repeat goes on", async () => {
    const { api } = await Programs.connected();
    const id = Programs.idOf(
      await api.ok("POST", "/tasks", { line: "Descale every! 7 days" }),
    );
    expect(
      await api.ok("POST", `/tasks/${id}/complete`, { on: "2026-12-14" }),
    ).toMatchObject({ completedAt: null, due: { date: "2026-12-21" } });
    for (const body of [{ on: "2026-12-18" }, { on: "monday" }, { day: 1 }]) {
      const [status] = await api.fails("POST", `/tasks/${id}/complete`, body);
      expect(status).toBe(400);
    }
  });

  it("take in when they were done before, and change nothing else", async () => {
    const { h, api } = await Programs.connected();
    const userId = Programs.idOf(await api.ok("GET", "/user"));
    const id = Programs.idOf(
      await api.ok("POST", "/tasks", { line: "Descale every 7 days" }),
    );
    const before = await api.ok("GET", `/tasks/${id}`);
    const past = {
      completions: [
        { on: "2026-11-02" },
        { at: "2026-10-05T18:30:00Z" },
        { at: "2026-10-05T20:30:00Z" },
        { on: "2026-11-02", by: userId },
      ],
    };
    expect(
      await api.ok("POST", `/tasks/${id}/completions`, past),
    ).toStrictEqual({ id, recorded: 3, skipped: 1 });
    expect(
      await api.ok("POST", `/tasks/${id}/completions`, past),
    ).toStrictEqual({ id, recorded: 0, skipped: 4 });
    expect(await api.ok("GET", `/tasks/${id}`)).toStrictEqual(before);

    const history = new HistoryService(h.store, h.workspace);
    expect(
      history.all(userId).map(({ event, at }) => [event, at.slice(0, 10)]),
    ).toStrictEqual([
      ["added", "2026-12-17"],
      ["completed", "2026-11-02"],
      ["completed", "2026-10-05"],
      ["completed", "2026-10-05"],
    ]);
    expect(
      history.completions(userId).map(({ day, count }) => [day, count]),
    ).toStrictEqual([
      ["2026-10-05", 2],
      ["2026-11-02", 1],
    ]);
  });

  it("refuse a past that is wrong, and then keep none of it", async () => {
    const { h, api } = await Programs.connected();
    const userId = Programs.idOf(await api.ok("GET", "/user"));
    const id = Programs.idOf(
      await api.ok("POST", "/tasks", { title: "Descale" }),
    );
    for (const wrong of [
      { on: "2026-12-18" },
      { at: "2027-01-01T00:00:00Z" },
      { on: "2026-02-30" },
      { on: "0000-02-29" },
      { at: "0000-02-29T08:00:00Z" },
      { on: "2026-11-02", at: "2026-11-02T08:00:00Z" },
      { on: "2026-11-02", by: "nobody" },
      {},
    ]) {
      const [status] = await api.fails("POST", `/tasks/${id}/completions`, {
        completions: [{ on: "2026-11-01" }, wrong],
      });
      expect(status).toBe(400);
    }
    expect(
      new HistoryService(h.store, h.workspace)
        .all(userId)
        .map(({ event }) => event),
    ).toStrictEqual(["added"]);
  });

  it("are found by query and place, a page at a time", async () => {
    const { h, api } = await Programs.connected();
    const trip = Programs.idOf(
      await api.ok("POST", "/projects", { name: "Trip" }),
    );
    for (const line of ["A today", "B #Trip", "C today #Trip", "D"]) {
      await api.ok("POST", "/tasks", { line });
      h.clock.advance(1000);
    }
    const query = encodeURIComponent("today & #Trip");
    expect(await api.names(`/tasks?query=${query}`)).toStrictEqual(["C"]);
    expect(await api.names(`/tasks?projectId=${trip}`)).toStrictEqual([
      "B",
      "C",
    ]);
    const first = await api.page("/tasks?limit=3");
    expect(first.items.map((item) => item["title"])).toStrictEqual([
      "A",
      "B",
      "C",
    ]);
    expect(
      await api.names(`/tasks?limit=3&cursor=${first.nextCursor ?? ""}`),
    ).toStrictEqual(["D"]);
    expect(await api.ok("GET", "/tasks?limit=4")).toMatchObject({
      nextCursor: null,
    });
  });

  it("say what is wrong, and then change nothing", async () => {
    const { api } = await Programs.connected();
    const fails = async (body: unknown): Promise<[number, string]> =>
      api.fails("POST", "/tasks", body);
    expect(await fails({})).toStrictEqual([400, "Send either line or title"]);
    expect(await fails({ title: "x", when: "now" })).toStrictEqual([
      400,
      'Unrecognized key: "when"',
    ]);
    expect(await fails({ title: "x", due: "someday" })).toMatchObject([
      400,
      expect.stringContaining('"someday" is not a date'),
    ]);
    expect(await fails({ line: "tomorrow", labels: ["new"] })).toMatchObject([
      400,
      expect.any(String),
    ]);
    expect(await fails({ title: "x", projectId: "nope" })).toStrictEqual([
      404,
      "No such project",
    ]);
    expect(await api.fails("GET", "/tasks?query=%28today")).toMatchObject([
      400,
      expect.stringMatching(/^query, at character/),
    ]);
    const bad = await api.send("POST", "/tasks");
    expect(bad.status).toBe(400);
    expect(await api.names("/tasks?status=all")).toStrictEqual([]);
    expect(await api.names("/labels")).toStrictEqual([]);
  });
});

describe("projects, sections, labels, and comments", () => {
  it("are added, changed, listed, and deleted", async () => {
    const { api } = await Programs.connected();
    const trip = await api.ok("POST", "/projects", {
      name: "Trip",
      color: "teal",
    });
    const id = Programs.idOf(trip);
    expect(trip).toMatchObject({ color: "teal", archived: false });
    expect(
      await api.ok("POST", "/projects", { name: "Packing", parentId: id }),
    ).toMatchObject({ parentId: id });
    expect(
      await api.ok("PATCH", `/projects/${id}`, {
        name: "Journey",
        archived: true,
      }),
    ).toMatchObject({ name: "Journey", archived: true });
    await api.ok("PATCH", `/projects/${id}`, { archived: false });
    expect(await api.ok("GET", `/projects/${id}`)).toMatchObject({
      archived: false,
    });

    const section = Programs.idOf(
      await api.ok("POST", "/sections", { projectId: id, name: "Before" }),
    );
    await api.ok("PATCH", `/sections/${section}`, { name: "After" });
    expect(await api.names(`/sections?projectId=${id}`)).toStrictEqual([
      "After",
    ]);

    const label = await api.ok("POST", "/labels", { name: "bag" });
    expect(await api.ok("POST", "/labels", { name: "BAG" })).toStrictEqual(
      label,
    );
    expect(await api.names("/labels")).toStrictEqual(["bag"]);

    const comment = Programs.idOf(
      await api.ok("POST", "/comments", { projectId: id, body: "Hello" }),
    );
    const { name } = await api.ok("GET", "/user");
    expect(
      await api.ok("PATCH", `/comments/${comment}`, { body: "Goodbye" }),
    ).toMatchObject({ authorName: name });
    expect(await api.names(`/comments?projectId=${id}`)).toStrictEqual([
      "Goodbye",
    ]);
    expect(await api.names("/comments?taskId=other")).toStrictEqual([]);

    for (const path of [
      `/comments/${comment}`,
      `/labels/${Programs.idOf(label)}`,
      `/sections/${section}`,
      `/projects/${id}`,
    ]) {
      expect((await api.send("DELETE", path)).status).toBe(204);
      expect((await api.send("DELETE", path)).status).toBe(404);
    }
  });

  it("count a project's open tasks, without sub-tasks", async () => {
    const { api } = await Programs.connected();
    const id = Programs.idOf(
      await api.ok("POST", "/projects", { name: "Trip" }),
    );
    const parentId = Programs.idOf(
      await api.ok("POST", "/tasks", { title: "Pack", projectId: id }),
    );
    await api.ok("POST", "/tasks", { title: "Socks", parentId });
    const done = Programs.idOf(
      await api.ok("POST", "/tasks", { title: "Book", projectId: id }),
    );
    expect(await api.ok("GET", `/projects/${id}`)).toMatchObject({
      openTasks: 2,
      members: [],
    });
    await api.ok("POST", `/tasks/${done}/complete`);
    expect(await api.ok("GET", `/projects/${id}`)).toMatchObject({
      openTasks: 1,
    });
    expect(
      await api.ok("PATCH", `/projects/${id}`, { archived: true }),
    ).toMatchObject({ openTasks: 0 });
  });

  it("name the people who share them", () => {
    const team = new Group();
    team.share("bo");
    team.update("ana", "t1", { assigneeId: "bo" });
    const views = new ApiViews(team.state("ana"));
    const task = team.state("ana").task.get("t1");
    assert.ok(task !== undefined);
    expect(views.task(task).assigneeName).toBe("bo");
    const project = team.state("ana").project.get(task.projectId);
    assert.ok(project !== undefined);
    expect(views.project(project).members).toContainEqual({
      id: "bo",
      name: "bo",
    });
  });

  it("do not name someone who left the project, whatever else is shared", () => {
    const team = new Group();
    team.share("bo");
    team.put("bo", {
      kind: "comment",
      value: { ...Made.comment("c2", "t1"), authorId: "bo" },
    });
    const nameOfAuthor = (): string | null | undefined => {
      const state = team.state("ana");
      const comment = state.comment.get("c2");
      assert.ok(comment !== undefined);
      return new ApiViews(state).comment(comment).authorName;
    };
    expect(nameOfAuthor()).toBe("bo");
    team.put("ana", { kind: "project", value: Made.project("other") });
    team.h.sharing.add("ana", "other", "bo", "editor");
    team.h.sharing.remove("ana", "team", "bo");
    expect(nameOfAuthor()).toBeNull();
  });

  it("keep the Inbox", async () => {
    const { api } = await Programs.connected();
    const { inboxId } = await api.ok("GET", "/user");
    expect((await api.fails("DELETE", `/projects/${String(inboxId)}`))[0]).toBe(
      400,
    );
  });
});

/** Attaches files to comments. */
class Files {
  /** Put a file on a new comment of `team`'s task as one of its people; returns the file's id. */
  static async attached(team: Group, userId: string): Promise<string> {
    const file = await team.h.files.save(
      userId,
      "Ana's plan ü.png",
      "image/png",
      new Uint8Array([0, 200, 255]),
    );
    const error = team.put(userId, {
      kind: "comment",
      value: { ...Made.comment("with-file", "t1"), attachments: [file] },
    });
    assert.equal(error, null);
    return file.id;
  }

  /** A client with a token that may only read. */
  static reader(team: Group, userId: string): Client {
    const tokens = new TokenService(team.h.store, team.h.clock);
    return new Client(
      team.h,
      tokens.create(userId, "Reader", ["tasks:read"]).secret,
    );
  }

  /** A client with a token that may change things. */
  static writer(team: Group, userId: string): Client {
    const tokens = new TokenService(team.h.store, team.h.clock);
    return new Client(
      team.h,
      tokens.create(userId, "Writer", [...TokenScopes.all.keys()]).secret,
    );
  }

  /** Add a file as a program does; returns what came back. */
  static async added(api: Client, file: File): Promise<Json> {
    const response = await api.form("/files", Files.form(file));
    assert.equal(response.status, 201);
    return Harness.json<Json>(response);
  }

  /** A form with one part named `file`. */
  static form(file: File | string): FormData {
    const form = new FormData();
    form.append("file", file);
    return form;
  }

  /** The status and message of a form that must fail. */
  static async refusal(api: Client, form: FormData): Promise<[number, string]> {
    const response = await api.form("/files", form);
    const { error } = await Harness.json<{ error: { message: string } }>(
      response,
    );
    return [response.status, error.message];
  }
}

describe("files", () => {
  it("come back whole, as something a browser saves rather than runs", async () => {
    const team = new Group();
    const id = await Files.attached(team, "ana");
    const api = Files.reader(team, "ana");

    const { items } = await api.page("/comments?taskId=t1");
    expect(items.at(-1)?.["attachments"]).toStrictEqual([
      { id, name: "Ana's plan ü.png", type: "image/png", size: 3 },
    ]);
    const response = await api.send("GET", `/files/${id}`);

    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toStrictEqual(
      new Uint8Array([0, 200, 255]),
    );
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "application/octet-stream",
      "content-disposition":
        "attachment; filename*=UTF-8''Ana%27s%20plan%20%C3%BC.png",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
  });

  it("open only to people who share the project", async () => {
    const team = new Group();
    const id = await Files.attached(team, "ana");
    const api = Files.reader(team, "bo");
    const refused = [404, "No comment has this file"];

    expect(await api.fails("GET", `/files/${id}`)).toStrictEqual(refused);
    team.share("bo");
    expect((await api.send("GET", `/files/${id}`)).status).toBe(200);
  });

  it("are gone with their comment, and need one", async () => {
    const team = new Group();
    const id = await Files.attached(team, "ana");
    const loose = await team.h.files.save(
      "ana",
      "draft.txt",
      "text/plain",
      new Uint8Array([1]),
    );
    const api = Files.reader(team, "ana");
    const refused = [404, "No comment has this file"];

    team.h.api.remove("ana", "comment", "with-file");

    expect(await api.fails("GET", `/files/${id}`)).toStrictEqual(refused);
    expect(await api.fails("GET", `/files/${loose.id}`)).toStrictEqual(refused);
  });
});

describe("adding files", () => {
  it("puts them on a new comment, whole and with their names", async () => {
    const api = Files.writer(new Group(), "ana");
    const bytes = new Uint8Array([0, 200, 255]);

    const shot = await Files.added(
      api,
      new File([bytes], "shot ü.png", { type: "image/png" }),
    );
    const notes = await Files.added(
      api,
      new File(["a"], "notes.txt", { type: "text/plain; charset=utf-8" }),
    );
    const comment = await api.ok("POST", "/comments", {
      taskId: "t1",
      attachmentIds: [shot["id"], notes["id"], shot["id"]],
    });

    expect(shot).toMatchObject({
      name: "shot ü.png",
      type: "image/png",
      size: 3,
    });
    expect(notes).toMatchObject({ type: "text/plain" });
    expect(comment).toMatchObject({ body: "", attachments: [shot, notes] });
    const back = await api.send("GET", `/files/${Programs.idOf(shot)}`);
    expect(new Uint8Array(await back.arrayBuffer())).toStrictEqual(bytes);
  });

  it("lets a file on a comment be used again by those who can list it", async () => {
    const team = new Group();
    const id = await Files.attached(team, "ana");
    team.share("bo");
    const api = Files.writer(team, "bo");
    const again = { taskId: "t1", attachmentIds: [id] };

    const comment = await api.ok("POST", "/comments", again);
    expect(comment).toMatchObject({ attachments: [{ id }] });

    team.h.api.remove("bo", "comment", Programs.idOf(comment));
    team.h.api.remove("ana", "comment", "with-file");
    expect((await api.fails("POST", "/comments", again))[0]).toBe(400);
  });

  it("keeps a type that a comment can hold", async () => {
    const api = Files.writer(new Group(), "ana");
    const type = `text/${"x".repeat(300)}`;

    expect(
      await Files.added(api, new File(["a"], "odd", { type })),
    ).toMatchObject({ type: "application/octet-stream" });
  });

  it("needs a token that may change things", async () => {
    const api = Files.reader(new Group(), "ana");

    expect(
      await Files.refusal(api, Files.form(new File(["a"], "a.txt"))),
    ).toStrictEqual([403, expect.stringContaining("the scope tasks:write")]);
  });

  it("says what is wrong with what was sent", async () => {
    const api = Files.writer(new Group(), "ana");
    const notFile = [
      400,
      "file: send the file itself, with its name, not text",
    ];

    expect(await Files.refusal(api, Files.form("shot.png"))).toStrictEqual(
      notFile,
    );
    expect(await Files.refusal(api, new FormData())).toStrictEqual(notFile);
    expect(
      await Files.refusal(api, Files.form(new File([], "empty.txt"))),
    ).toStrictEqual([400, "Attach a file between 1 byte and 25 MB"]);
    const json = await api.fails("POST", "/files", { file: "shot.png" });
    expect(json[0]).toBe(400);
  });

  it("takes 25 MB and no more", async () => {
    const api = Files.writer(new Group(), "ana");
    const most = 25 * 1024 * 1024;

    await Files.added(api, new File([new Uint8Array(most)], "most.bin"));
    const [over] = await Files.refusal(
      api,
      Files.form(new File([new Uint8Array(most + 1)], "over.bin")),
    );
    const far = await Files.refusal(
      api,
      Files.form(new File([new Uint8Array(most * 1.1)], "far.bin")),
    );

    expect(over).toBe(400);
    expect(far).toStrictEqual([
      413,
      "This is more than the server takes at once",
    ]);
  });

  it("does not attach the file of someone else, or a file that is not there", async () => {
    const team = new Group();
    const mine = await Files.added(
      Files.writer(team, "ana"),
      new File(["a"], "secret.txt"),
    );
    team.share("bo");
    const api = Files.writer(team, "bo");

    for (const id of [Programs.idOf(mine), "nope"]) {
      expect(
        await api.fails("POST", "/comments", {
          taskId: "t1",
          body: "look",
          attachmentIds: [id],
        }),
      ).toStrictEqual([
        400,
        `attachmentIds: no file has the id ${id}; add the file first`,
      ]);
    }
    expect(
      await api.fails("POST", "/comments", { taskId: "t1" }),
    ).toStrictEqual([400, "Send a body, attachmentIds, or both"]);
  });
});

describe("the OpenAPI document", () => {
  it("describes every operation without a token", async () => {
    const h = Harness.open();
    const response = await h.app.request("/api/v1/openapi.json");
    const document = await Harness.json<{
      paths: Record<string, Record<string, Json>>;
    }>(response);
    expect(document.paths["/tasks"]?.["post"]).toMatchObject({
      operationId: "addTask",
      requestBody: {
        content: {
          "application/json": { schema: { additionalProperties: false } },
        },
      },
    });
    expect(document.paths["/tasks/{id}"]?.["patch"]).toMatchObject({
      parameters: [{ name: "id", in: "path" }],
    });
    const names = Object.values(document.paths).flatMap((path) =>
      Object.values(path).map(({ operationId }) => operationId),
    );
    expect(new Set(names).size).toBe(names.length);
    expect(names).toHaveLength(27);
  });

  it("is kept in the repository, where other projects read it", async () => {
    // After a change to the API, run this test with `-u` to write the document again.
    const document = OpenApiWriter.write(server.version, API_PATH);
    await expect(`${JSON.stringify(document, null, 2)}\n`).toMatchFileSnapshot(
      "../../../docs/openapi.json",
    );
  });
});
