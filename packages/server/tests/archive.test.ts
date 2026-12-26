/** @file Tests for the full export: everything comes out, and goes into another server as it was. */

import type { Comment, Task } from "@waymark/core";
import type { Change, Command, WorkspaceState } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import { readZip, writeZip, type ZipEntry } from "../src/archive/zip.ts";
import { harness, send, signedIn, type Harness } from "./harness.ts";

const AT = "2026-12-17T09:00:00.000Z";
const BASE = { createdAt: AT, updatedAt: AT, deletedAt: null };
const MB = 1024 * 1024;

let counter = 0;

/** A command storing an entity. */
function put(target: Extract<Command, { type: "put" }>["target"]): Command {
  counter++;
  return { id: `c${String(counter)}`, type: "put", target };
}

/** A task with defaults. */
function task(id: string, projectId: string, more: Partial<Task> = {}): Task {
  return {
    ...BASE,
    id,
    title: id,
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
    reminders: [],
    uncompletable: false,
    completedAt: null,
    completionCount: 0,
    collapsed: false,
    ...more,
  };
}

/** The first user's id. */
function me(h: Harness): string {
  return h.store.users()[0]?.id ?? "";
}

/** The user's Inbox id. */
function inbox(h: Harness): string {
  const projects = [...h.workspace.state(me(h)).project.values()];
  return projects.find(({ isInbox }) => isInbox)?.id ?? "";
}

/** Run commands that must all apply. */
function run(h: Harness, commands: readonly Command[]): void {
  for (const { status, error } of h.workspace.apply(me(h), commands)) {
    expect([status, error]).toStrictEqual(["applied", null]);
  }
}

/** A server with some of everything. */
async function filled(): Promise<{ h: Harness; cookie: string }> {
  const h = harness();
  const cookie = await signedIn(h);
  const file = await h.files.save(
    me(h),
    "map: north.txt",
    "text/plain",
    Buffer.from("Turn left"),
  );
  const comment: Comment = {
    ...BASE,
    id: "note",
    taskId: "pack",
    projectId: null,
    body: "See the map",
    attachments: [file],
  };
  run(h, [
    put({
      kind: "project",
      value: {
        ...BASE,
        id: "trip",
        name: "Trip",
        description: "",
        color: "teal",
        parentId: null,
        order: "V",
        isInbox: false,
        favorite: true,
        archivedAt: null,
        collapsed: false,
      },
    }),
    put({
      kind: "section",
      value: {
        ...BASE,
        id: "before",
        projectId: "trip",
        name: "Before",
        order: "V",
        archivedAt: null,
        collapsed: false,
      },
    }),
    put({
      kind: "label",
      value: {
        ...BASE,
        id: "bag",
        name: "bag",
        color: "red",
        order: "V",
        favorite: false,
      },
    }),
    put({
      kind: "task",
      value: task("pack", "trip", { sectionId: "before", labels: ["bag"] }),
    }),
    put({
      kind: "task",
      value: task("socks", "trip", { sectionId: "before", parentId: "pack" }),
    }),
    put({ kind: "task", value: task("milk", inbox(h)) }),
    put({ kind: "task", value: task("gone", "trip") }),
    put({ kind: "comment", value: comment }),
    put({
      kind: "display",
      value: {
        ...BASE,
        id: "project/trip",
        grouping: "priority",
        sorting: "name",
        descending: false,
        showCompleted: true,
      },
    }),
    put({
      kind: "setting",
      value: { ...BASE, id: "homeView", value: "#/project/trip" },
    }),
    { id: "bin", type: "delete", at: AT, kind: "task", entityId: "gone" },
    {
      id: "done",
      type: "complete",
      at: AT,
      today: "2026-12-17",
      taskId: "socks",
    },
  ]);
  return { h, cookie };
}

/** Download an export. */
async function download(h: Harness, cookie: string): Promise<Uint8Array> {
  const response = await send(h, "GET", "/api/export", undefined, cookie);
  expect(response.status).toBe(200);
  return new Uint8Array(await response.arrayBuffer());
}

/** Upload a file to import. */
async function upload(
  h: Harness,
  cookie: string,
  bytes: Uint8Array,
  name = "",
): Promise<Response> {
  return Promise.resolve(
    h.app.request("/api/import", {
      method: "POST",
      headers: {
        "x-waymark-client": "test",
        "x-file-name": encodeURIComponent(name),
        cookie,
      },
      body: new Uint8Array(bytes),
    }),
  );
}

/** Make a ZIP from entries. */
async function zip(entries: readonly ZipEntry[]): Promise<Uint8Array> {
  const source = async function* (): AsyncGenerator<ZipEntry> {
    for (const entry of entries) {
      yield await Promise.resolve(entry);
    }
  };
  const parts: Uint8Array[] = [];
  for await (const part of writeZip(source(), new Date(AT))) {
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** A ZIP holding only a document. */
async function zipOf(document: unknown): Promise<Uint8Array> {
  return zip([
    { name: "waymark.json", bytes: Buffer.from(JSON.stringify(document)) },
  ]);
}

/** The one entity of a kind whose title or name matches. */
function named(
  state: WorkspaceState,
  kind: "task" | "project" | "section",
  name: string,
): NonNullable<Change["entity"]> {
  const found = [...state[kind].values()].filter(
    (entity) => ("title" in entity ? entity.title : entity.name) === name,
  );
  expect(found).toHaveLength(1);
  const [entity] = found;
  if (entity === undefined) {
    throw new Error(`No ${kind} named ${name}`);
  }
  return entity;
}

describe("exporting", () => {
  it("holds everything in a document anyone can read, and the files beside it", async () => {
    const { h, cookie } = await filled();
    const files = readZip(await download(h, cookie));
    const text = files.get("waymark.json")?.(MB) ?? new Uint8Array();
    const document = JSON.parse(Buffer.from(text).toString()) as Record<
      string,
      unknown
    >;
    expect(document).toMatchObject({
      format: "waymark",
      version: 1,
      user: { name: "Mika" },
      completions: [{ day: "2026-12-17", projectId: "trip", count: 1 }],
    });
    expect(document["history"]).not.toStrictEqual([]);
    const [, name = ""] = [...files.keys()];
    expect(name).toMatch(/^files\/[^/]+\/map_ north\.txt$/);
    expect(Buffer.from(files.get(name)?.(MB) ?? []).toString()).toBe(
      "Turn left",
    );
  });

  it("is only for people who are signed in", async () => {
    const h = harness();
    expect((await send(h, "GET", "/api/export")).status).toBe(401);
    expect((await upload(h, "", new Uint8Array([1]))).status).toBe(401);
  });
});

describe("importing", () => {
  it("brings everything but the trash to a new server", async () => {
    const { h: old, cookie: oldCookie } = await filled();
    const bytes = await download(old, oldCookie);
    const h = harness();
    const cookie = await signedIn(h);
    const response = await upload(h, cookie, bytes);
    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({
      projects: 1,
      tasks: 3,
      comments: 1,
      files: 1,
      skipped: 0,
      unread: [],
    });
    const state = h.workspace.state(me(h));
    const trip = named(state, "project", "Trip");
    const before = named(state, "section", "Before");
    const pack = named(state, "task", "pack");
    expect(trip).toMatchObject({ color: "teal", favorite: true });
    expect(before).toMatchObject({ projectId: trip.id });
    expect(pack).toMatchObject({
      projectId: trip.id,
      sectionId: before.id,
      labels: ["bag"],
      createdAt: AT,
    });
    expect(named(state, "task", "socks")).toMatchObject({
      parentId: pack.id,
      completedAt: AT,
    });
    expect(named(state, "task", "milk")).toMatchObject({ projectId: inbox(h) });
    expect(state.display.get(`project/${trip.id}`)).toMatchObject({
      grouping: "priority",
    });
    expect(state.setting.get("homeView")?.value).toBe(`#/project/${trip.id}`);
    const [comment] = [...state.comment.values()];
    expect(comment).toMatchObject({ taskId: pack.id, authorId: me(h) });
    const stored = await h.files.open(me(h), comment?.attachments[0]?.id ?? "");
    expect(Buffer.from(stored.bytes).toString()).toBe("Turn left");
    expect(h.store.completionTallies(me(h))).toStrictEqual([
      { day: "2026-12-17", projectId: trip.id, count: 1 },
    ]);
  });

  it("adds a second copy next to the first, and changes nothing that was there", async () => {
    const { h, cookie } = await filled();
    const before = h.workspace.state(me(h));
    expect((await upload(h, cookie, await download(h, cookie))).status).toBe(
      200,
    );
    const after = h.workspace.state(me(h));
    for (const kind of ["project", "section", "label", "task"] as const) {
      for (const [id, entity] of before[kind]) {
        expect(after[kind].get(id)).toStrictEqual(entity);
      }
    }
    expect(after.label.size).toBe(1);
    const orders = [...after.project.values()]
      .filter(({ name }) => name === "Trip")
      .map(({ order }) => order);
    expect(new Set(orders).size).toBe(2);
    expect(h.store.completionTallies(me(h))).toHaveLength(1);
  });

  it("says who wrote a comment, and which files are missing", async () => {
    const { h: old, cookie: oldCookie } = await filled();
    const read = readZip(await download(old, oldCookie)).get("waymark.json");
    const document = JSON.parse(Buffer.from(read?.(MB) ?? []).toString()) as {
      entities: { comment: Comment[]; member: unknown[] };
    };
    document.entities.comment = document.entities.comment.map((comment) => ({
      ...comment,
      authorId: "robin",
    }));
    document.entities.member = [
      {
        ...BASE,
        id: "m",
        projectId: "trip",
        userId: "robin",
        name: "Robin",
        role: "editor",
      },
    ];
    const h = harness();
    const cookie = await signedIn(h);
    expect((await upload(h, cookie, await zipOf(document))).status).toBe(200);
    const [comment] = [...h.workspace.state(me(h)).comment.values()];
    expect(comment?.body).toBe(
      "**Robin:** See the map\n\n(1 attached file was not in the export.)",
    );
  });

  it.each([
    [
      "something that is not a ZIP",
      async () => Promise.resolve(Buffer.from("hello")),
    ],
    ["nothing", async () => Promise.resolve(new Uint8Array())],
    ["a ZIP of something else", async () => zip([])],
    ["another JSON file", async () => zipOf({ name: "other" })],
  ])("turns down %s", async (_, file) => {
    const h = harness();
    const cookie = await signedIn(h);
    const response = await upload(h, cookie, await file());
    expect(response.status).toBe(400);
    expect(JSON.stringify(await response.json())).toContain(
      "not a Waymark export",
    );
  });

  it("adds nothing when part of the file is wrong, and says which part", async () => {
    const { h: old, cookie: oldCookie } = await filled();
    const read = readZip(await download(old, oldCookie)).get("waymark.json");
    const document = JSON.parse(Buffer.from(read?.(MB) ?? []).toString()) as {
      version: number;
      entities: { task: { priority: number }[] };
    };
    const h = harness();
    const cookie = await signedIn(h);
    const [first] = document.entities.task;
    if (first === undefined) {
      throw new Error("The export has no tasks");
    }
    first.priority = 9;
    const wrong = await upload(h, cookie, await zipOf(document));
    expect(JSON.stringify(await wrong.json())).toContain(
      "entities.task.0.priority",
    );
    document.version = 2;
    const newer = await upload(h, cookie, await zipOf(document));
    expect(JSON.stringify(await newer.json())).toContain("newer version");
    expect(h.workspace.state(me(h)).task.size).toBe(0);
  });
});

describe("ZIP files", () => {
  it("read back as they were written", async () => {
    const entries = [
      { name: "a.txt", bytes: Buffer.from("a".repeat(5000)) },
      { name: "ä/b.bin", bytes: Buffer.from([0, 255, 7]) },
      { name: "empty", bytes: Buffer.alloc(0) },
    ];
    const read = readZip(await zip(entries));
    expect(
      [...read].map(([name, bytes]) => [name, Buffer.from(bytes(MB))]),
    ).toStrictEqual(entries.map(({ name, bytes }) => [name, bytes]));
  });

  it("are turned down when damaged, or when a file is larger than allowed", async () => {
    const bytes = Buffer.from(
      await zip([{ name: "a.txt", bytes: Buffer.from("a".repeat(5000)) }]),
    );
    expect(() => readZip(bytes).get("a.txt")?.(100)).toThrow("damaged");
    bytes[38] = (bytes[38] ?? 0) ^ 0xff;
    expect(() => readZip(bytes).get("a.txt")?.(MB)).toThrow("damaged");
    expect(() => readZip(bytes.subarray(0, 60))).toThrow("damaged");
  });

  it("keep files that have the same name", async () => {
    const read = readZip(
      await zip(
        ["1", "2", "3"].map((text) => ({
          name: "a/b.csv",
          bytes: Buffer.from(text),
        })),
      ),
    );
    expect(
      [...read].map(([name, bytes]) => [
        name,
        String.fromCharCode(...bytes(MB)),
      ]),
    ).toStrictEqual([
      ["a/b.csv", "1"],
      ["a/b (2).csv", "2"],
      ["a/b (3).csv", "3"],
    ]);
  });

  it("unpack only so much altogether", async () => {
    const half = Buffer.from("a".repeat(600));
    const read = readZip(
      await zip([
        { name: "a.txt", bytes: half },
        { name: "b.txt", bytes: half },
      ]),
      1000,
    );
    expect(read.get("a.txt")?.(MB)).toHaveLength(600);
    expect(() => read.get("b.txt")?.(MB)).toThrow("damaged");
  });
});

describe("files from other task managers", () => {
  const csv = (title: string): Uint8Array => Buffer.from(`Title\n${title}\n`);

  it("come in alone or several to a ZIP, next to files that are something else", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const alone = await upload(h, cookie, csv("Knit"), "Winter plans.csv");
    expect(await alone.json()).toStrictEqual({
      projects: 1,
      tasks: 1,
      comments: 0,
      files: 0,
      skipped: 0,
      unread: [],
    });
    const several = await upload(
      h,
      cookie,
      await zip([
        { name: "Inbox.csv", bytes: csv("Mend") },
        { name: "Summer.csv", bytes: csv("Swim") },
        { name: "settings.json", bytes: Buffer.from("{}") },
        { name: "__MACOSX/._Summer.csv", bytes: Buffer.from([0]) },
        { name: "read me.html", bytes: Buffer.from("Hello") },
      ]),
      "backup.zip",
    );
    expect(await several.json()).toMatchObject({
      projects: 1,
      tasks: 2,
      unread: [
        {
          name: "settings.json",
          reason: expect.stringContaining("JSON file") as string,
        },
      ],
    });
    const state = h.workspace.state(me(h));
    expect(
      [...state.project.values()].map(({ name }) => name).sort(),
    ).toStrictEqual(["Inbox", "Summer", "Winter plans"]);
    const mend = [...state.task.values()].find(({ title }) => title === "Mend");
    expect(mend?.projectId).toBe(inbox(h));
  });

  it("say why when there is nothing to read", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const answer = await upload(h, cookie, Buffer.from("{}"), "x.json");
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({
      error: { message: expect.stringContaining("JSON file") as string },
    });
  });
});
