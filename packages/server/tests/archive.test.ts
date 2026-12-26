/** @file Tests for the full export: everything comes out, and goes into another server as it was. */

import assert from "node:assert/strict";

import type { Comment, Task } from "@waymark/core";
import type { Change, Command, WorkspaceState } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import { ZipReader, ZipWriter, type ZipEntry } from "../src/archive/zip.ts";
import { Harness, Ids } from "./harness.ts";

/** Fills a workspace, and makes archives of it and others. */
class Archives {
  static readonly at = "2026-12-17T09:00:00.000Z";
  static readonly base = {
    createdAt: Archives.at,
    updatedAt: Archives.at,
    deletedAt: null,
  };
  static readonly mb = 1024 * 1024;

  /** The first user's id. */
  static me(h: Harness): string {
    return h.store.users.all()[0]?.id ?? "";
  }

  /** The user's Inbox id. */
  static inbox(h: Harness): string {
    const projects = [...h.workspace.state(Archives.me(h)).project.values()];
    return projects.find(({ isInbox }) => isInbox)?.id ?? "";
  }

  /** A server with some of everything. */
  static async filled(): Promise<{ h: Harness; cookie: string }> {
    const h = Harness.open();
    const cookie = await h.signIn();
    const file = await h.files.save(
      Archives.me(h),
      "map: north.txt",
      "text/plain",
      Buffer.from("Turn left"),
    );
    const comment: Comment = {
      ...Archives.base,
      id: "note",
      taskId: "pack",
      projectId: null,
      body: "See the map",
      attachments: [file],
    };
    Archives.#run(h, [
      Archives.#put({
        kind: "project",
        value: {
          ...Archives.base,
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
      Archives.#put({
        kind: "section",
        value: {
          ...Archives.base,
          id: "before",
          projectId: "trip",
          name: "Before",
          order: "V",
          archivedAt: null,
          collapsed: false,
        },
      }),
      Archives.#put({
        kind: "label",
        value: {
          ...Archives.base,
          id: "bag",
          name: "bag",
          color: "red",
          order: "V",
          favorite: false,
        },
      }),
      Archives.#put({
        kind: "task",
        value: Archives.#task("pack", "trip", {
          sectionId: "before",
          labels: ["bag"],
        }),
      }),
      Archives.#put({
        kind: "task",
        value: Archives.#task("socks", "trip", {
          sectionId: "before",
          parentId: "pack",
        }),
      }),
      Archives.#put({
        kind: "task",
        value: Archives.#task("milk", Archives.inbox(h)),
      }),
      Archives.#put({ kind: "task", value: Archives.#task("gone", "trip") }),
      Archives.#put({ kind: "comment", value: comment }),
      Archives.#put({
        kind: "display",
        value: {
          ...Archives.base,
          id: "project/trip",
          grouping: "priority",
          sorting: "name",
          descending: false,
          showCompleted: true,
        },
      }),
      Archives.#put({
        kind: "setting",
        value: { ...Archives.base, id: "homeView", value: "#/project/trip" },
      }),
      {
        id: "bin",
        type: "delete",
        at: Archives.at,
        kind: "task",
        entityId: "gone",
      },
      {
        id: "done",
        type: "complete",
        at: Archives.at,
        today: "2026-12-17",
        taskId: "socks",
      },
    ]);
    return { h, cookie };
  }

  /** Download an export. */
  static async download(h: Harness, cookie: string): Promise<Uint8Array> {
    const response = await h.send("GET", "/api/export", undefined, cookie);
    assert.equal(response.status, 200);
    return new Uint8Array(await response.arrayBuffer());
  }

  /** Upload a file to import. */
  static async upload(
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
  static async zip(entries: readonly ZipEntry[]): Promise<Uint8Array> {
    const source = async function* (): AsyncGenerator<ZipEntry> {
      for (const entry of entries) {
        yield await Promise.resolve(entry);
      }
    };
    const parts: Uint8Array[] = [];
    for await (const part of ZipWriter.write(source(), new Date(Archives.at))) {
      parts.push(part);
    }
    return Buffer.concat(parts);
  }

  /** A ZIP holding only a document. */
  static async zipOf(document: unknown): Promise<Uint8Array> {
    return Archives.zip([
      { name: "waymark.json", bytes: Buffer.from(JSON.stringify(document)) },
    ]);
  }

  /** The one entity of a kind whose title or name matches. */
  static named(
    state: WorkspaceState,
    kind: "task" | "project" | "section",
    name: string,
  ): NonNullable<Change["entity"]> {
    const found = [...state[kind].values()].filter(
      (entity) => ("title" in entity ? entity.title : entity.name) === name,
    );
    const [entity] = found;
    if (entity === undefined || found.length > 1) {
      throw new Error(
        `${String(found.length)} of kind ${kind} are named ${name}`,
      );
    }
    return entity;
  }

  /** A command storing an entity. */
  static #put(target: Extract<Command, { type: "put" }>["target"]): Command {
    return { id: Ids.next(), type: "put", target };
  }

  /** A task with defaults. */
  static #task(id: string, projectId: string, more: Partial<Task> = {}): Task {
    return {
      ...Archives.base,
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

  /** Run commands that must all apply. */
  static #run(h: Harness, commands: readonly Command[]): void {
    for (const { status, error } of h.workspace.apply(
      Archives.me(h),
      commands,
    )) {
      assert.deepEqual([status, error], ["applied", null]);
    }
  }
}

describe("exporting", () => {
  it("holds everything in a document anyone can read, and the files beside it", async () => {
    const { h, cookie } = await Archives.filled();
    const files = ZipReader.read(await Archives.download(h, cookie));
    const text = files.get("waymark.json")?.(Archives.mb) ?? new Uint8Array();
    const document = Harness.parse<Record<string, unknown>>(
      Buffer.from(text).toString(),
    );
    expect(document).toMatchObject({
      format: "waymark",
      version: 1,
      user: { name: "Mika" },
      completions: [{ day: "2026-12-17", projectId: "trip", count: 1 }],
    });
    expect(document["history"]).not.toStrictEqual([]);
    const [, name = ""] = [...files.keys()];
    expect(name).toMatch(/^files\/[^/]+\/map_ north\.txt$/);
    expect(Buffer.from(files.get(name)?.(Archives.mb) ?? []).toString()).toBe(
      "Turn left",
    );
  });

  it("is only for people who are signed in", async () => {
    const h = Harness.open();
    expect((await h.send("GET", "/api/export")).status).toBe(401);
    expect((await Archives.upload(h, "", new Uint8Array([1]))).status).toBe(
      401,
    );
  });
});

describe("importing", () => {
  it("brings everything but the trash to a new server", async () => {
    const { h: old, cookie: oldCookie } = await Archives.filled();
    const bytes = await Archives.download(old, oldCookie);
    const h = Harness.open();
    const cookie = await h.signIn();
    const response = await Archives.upload(h, cookie, bytes);
    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual({
      projects: 1,
      tasks: 3,
      comments: 1,
      files: 1,
      skipped: 0,
      unread: [],
    });
    const state = h.workspace.state(Archives.me(h));
    const trip = Archives.named(state, "project", "Trip");
    const before = Archives.named(state, "section", "Before");
    const pack = Archives.named(state, "task", "pack");
    expect(trip).toMatchObject({ color: "teal", favorite: true });
    expect(before).toMatchObject({ projectId: trip.id });
    expect(pack).toMatchObject({
      projectId: trip.id,
      sectionId: before.id,
      labels: ["bag"],
      createdAt: Archives.at,
    });
    expect(Archives.named(state, "task", "socks")).toMatchObject({
      parentId: pack.id,
      completedAt: Archives.at,
    });
    expect(Archives.named(state, "task", "milk")).toMatchObject({
      projectId: Archives.inbox(h),
    });
    expect(state.display.get(`project/${trip.id}`)).toMatchObject({
      grouping: "priority",
    });
    expect(state.setting.get("homeView")?.value).toBe(`#/project/${trip.id}`);
    const [comment] = [...state.comment.values()];
    expect(comment).toMatchObject({
      taskId: pack.id,
      authorId: Archives.me(h),
    });
    const stored = await h.files.open(
      Archives.me(h),
      comment?.attachments[0]?.id ?? "",
    );
    expect(Buffer.from(stored.bytes).toString()).toBe("Turn left");
    expect(h.store.activity.completionTallies(Archives.me(h))).toStrictEqual([
      { day: "2026-12-17", projectId: trip.id, count: 1 },
    ]);
  });

  it("adds a second copy next to the first, and changes nothing that was there", async () => {
    const { h, cookie } = await Archives.filled();
    const before = h.workspace.state(Archives.me(h));
    expect(
      (await Archives.upload(h, cookie, await Archives.download(h, cookie)))
        .status,
    ).toBe(200);
    const after = h.workspace.state(Archives.me(h));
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
    expect(h.store.activity.completionTallies(Archives.me(h))).toHaveLength(1);
  });

  it("says who wrote a comment, and which files are missing", async () => {
    const { h: old, cookie: oldCookie } = await Archives.filled();
    const read = ZipReader.read(await Archives.download(old, oldCookie)).get(
      "waymark.json",
    );
    const document = Harness.parse<{
      entities: { comment: Comment[]; member: unknown[] };
    }>(Buffer.from(read?.(Archives.mb) ?? []).toString());
    document.entities.comment = document.entities.comment.map((comment) => ({
      ...comment,
      authorId: "robin",
    }));
    document.entities.member = [
      {
        ...Archives.base,
        id: "m",
        projectId: "trip",
        userId: "robin",
        name: "Robin",
        role: "editor",
      },
    ];
    const h = Harness.open();
    const cookie = await h.signIn();
    expect(
      (await Archives.upload(h, cookie, await Archives.zipOf(document))).status,
    ).toBe(200);
    const [comment] = [...h.workspace.state(Archives.me(h)).comment.values()];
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
    ["a ZIP of something else", async () => Archives.zip([])],
    ["another JSON file", async () => Archives.zipOf({ name: "other" })],
  ])("turns down %s", async (_, file) => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const response = await Archives.upload(h, cookie, await file());
    expect(response.status).toBe(400);
    expect(JSON.stringify(await response.json())).toContain(
      "not a Waymark export",
    );
  });

  it("adds nothing when part of the file is wrong, and says which part", async () => {
    const { h: old, cookie: oldCookie } = await Archives.filled();
    const read = ZipReader.read(await Archives.download(old, oldCookie)).get(
      "waymark.json",
    );
    const document = Harness.parse<{
      version: number;
      entities: { task: { priority: number }[] };
    }>(Buffer.from(read?.(Archives.mb) ?? []).toString());
    const h = Harness.open();
    const cookie = await h.signIn();
    const [first] = document.entities.task;
    assert.ok(first !== undefined);
    first.priority = 9;
    const wrong = await Archives.upload(
      h,
      cookie,
      await Archives.zipOf(document),
    );
    expect(JSON.stringify(await wrong.json())).toContain(
      "entities.task.0.priority",
    );
    document.version = 2;
    const newer = await Archives.upload(
      h,
      cookie,
      await Archives.zipOf(document),
    );
    expect(JSON.stringify(await newer.json())).toContain("newer version");
    expect(h.workspace.state(Archives.me(h)).task.size).toBe(0);
  });
});

describe("ZIP files", () => {
  it("read back as they were written", async () => {
    const entries = [
      { name: "a.txt", bytes: Buffer.from("a".repeat(5000)) },
      { name: "ä/b.bin", bytes: Buffer.from([0, 255, 7]) },
      { name: "empty", bytes: Buffer.alloc(0) },
    ];
    const read = ZipReader.read(await Archives.zip(entries));
    expect(
      [...read].map(([name, bytes]) => [name, Buffer.from(bytes(Archives.mb))]),
    ).toStrictEqual(entries.map(({ name, bytes }) => [name, bytes]));
  });

  it("are turned down when damaged, or when a file is larger than allowed", async () => {
    const bytes = Buffer.from(
      await Archives.zip([
        { name: "a.txt", bytes: Buffer.from("a".repeat(5000)) },
      ]),
    );
    expect(() => ZipReader.read(bytes).get("a.txt")?.(100)).toThrow("damaged");
    bytes[38] = (bytes[38] ?? 0) ^ 0xff;
    expect(() => ZipReader.read(bytes).get("a.txt")?.(Archives.mb)).toThrow(
      "damaged",
    );
    expect(() => ZipReader.read(bytes.subarray(0, 60))).toThrow("damaged");
  });

  it("keep files that have the same name", async () => {
    const read = ZipReader.read(
      await Archives.zip(
        ["1", "2", "3"].map((text) => ({
          name: "a/b.csv",
          bytes: Buffer.from(text),
        })),
      ),
    );
    expect(
      [...read].map(([name, bytes]) => [
        name,
        String.fromCharCode(...bytes(Archives.mb)),
      ]),
    ).toStrictEqual([
      ["a/b.csv", "1"],
      ["a/b (2).csv", "2"],
      ["a/b (3).csv", "3"],
    ]);
  });

  it("unpack only so much altogether", async () => {
    const half = Buffer.from("a".repeat(600));
    const read = ZipReader.read(
      await Archives.zip([
        { name: "a.txt", bytes: half },
        { name: "b.txt", bytes: half },
      ]),
      1000,
    );
    expect(read.get("a.txt")?.(Archives.mb)).toHaveLength(600);
    expect(() => read.get("b.txt")?.(Archives.mb)).toThrow("damaged");
  });
});

describe("files from other task managers", () => {
  const csv = (title: string): Uint8Array => Buffer.from(`Title\n${title}\n`);

  it("come in alone or several to a ZIP, next to files that are something else", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const alone = await Archives.upload(
      h,
      cookie,
      csv("Knit"),
      "Winter plans.csv",
    );
    expect(await alone.json()).toStrictEqual({
      projects: 1,
      tasks: 1,
      comments: 0,
      files: 0,
      skipped: 0,
      unread: [],
    });
    const several = await Archives.upload(
      h,
      cookie,
      await Archives.zip([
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
          reason: expect.stringContaining("JSON file") as unknown,
        },
      ],
    });
    const state = h.workspace.state(Archives.me(h));
    expect(
      [...state.project.values()].map(({ name }) => name).sort(),
    ).toStrictEqual(["Inbox", "Summer", "Winter plans"]);
    const mend = [...state.task.values()].find(({ title }) => title === "Mend");
    expect(mend?.projectId).toBe(Archives.inbox(h));
  });

  it("say why when there is nothing to read", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const answer = await Archives.upload(
      h,
      cookie,
      Buffer.from("{}"),
      "x.json",
    );
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({
      error: { message: expect.stringContaining("JSON file") as unknown },
    });
  });
});
