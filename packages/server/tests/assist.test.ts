/** @file Tests for speaking tasks and finding them by meaning, with an account's own API key. */

import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { HttpModels, SecretBox } from "../src/assist/index.ts";
import { HttpError } from "../src/shared/errors.ts";
import { Harness } from "./harness.ts";

const KEY = "sk-test-0123456789abcdef";
const OPENAI = "https://api.openai.com/v1";

/** A signed-in owner, and what they do with their key. */
class Desk {
  readonly h: Harness;
  readonly cookie: string;

  private constructor(h: Harness, cookie: string) {
    this.h = h;
    this.cookie = cookie;
  }

  /** Sign in, and give a key unless there is to be none. */
  static async open(change: object | null = {}): Promise<Desk> {
    const h = Harness.open();
    const desk = new Desk(h, await h.signIn());
    if (change !== null) {
      await desk.change({ key: KEY, address: OPENAI, ...change });
    }
    return desk;
  }

  /** Change the settings. */
  async change(body: object): Promise<Response> {
    return this.h.send("POST", "/api/assist", body, this.cookie);
  }

  /** The settings as the app sees them. */
  async settings(): Promise<Record<string, unknown>> {
    const url = "/api/assist";
    return Harness.json(await this.h.send("GET", url, undefined, this.cookie));
  }

  /** Say something. */
  async say(sound = "sound"): Promise<Response> {
    return this.h.app.request("/api/assist/spoken", {
      method: "POST",
      headers: {
        "content-type": "audio/webm;codecs=opus",
        "x-waymark-client": "test",
        cookie: this.cookie,
      },
      body: sound,
    });
  }

  /** Add tasks to the Inbox. */
  async add(...titles: readonly string[]): Promise<void> {
    const token = await this.h.send(
      "POST",
      "/api/tokens",
      { scopes: ["tasks:write"] },
      this.cookie,
    );
    const { secret } = await Harness.json<{ secret: string }>(token);
    for (const title of titles) {
      await this.h.send(
        "POST",
        "/api/v1/tasks",
        { title },
        { headers: { authorization: `Bearer ${secret}` } },
      );
    }
  }

  /** The titles of the tasks a search by meaning finds. */
  async find(text: string): Promise<(string | undefined)[]> {
    const answer = await this.h.send(
      "POST",
      "/api/assist/find",
      { text },
      this.cookie,
    );
    const { ids } = await Harness.json<{ ids: string[] }>(answer);
    const { id } = this.h.store.users.all()[0] ?? { id: "" };
    const { task } = this.h.workspace.state(id);
    return ids.map((each) => task.get(each)?.title);
  }
}

/** A task as the model writes it, where the test does not say otherwise. */
const TASK = {
  title: "Buy milk",
  when: null,
  deadline: null,
  project: null,
  labels: [],
  priority: null,
  description: null,
  subTasks: [],
};

describe("the settings", () => {
  it("say how the key ends and never what it is", async () => {
    const desk = await Desk.open();
    const settings = await desk.settings();
    expect(settings).toMatchObject({
      keyEnd: "cdef",
      voice: true,
      meaning: false,
    });
    expect(JSON.stringify(settings)).not.toContain(KEY);
    const { id } = desk.h.store.users.all()[0] ?? { id: "" };
    expect(desk.h.store.assists.get(id)?.sealedKey).not.toContain(KEY);
  });

  it("need a key first", async () => {
    const desk = await Desk.open(null);
    await expect(desk.settings()).resolves.toMatchObject({ keyEnd: null });
    expect((await desk.change({ voice: true })).status).toBe(400);
    expect((await desk.say()).status).toBe(409);
  });

  it("keep the key when something else changes, and forget it when asked", async () => {
    const desk = await Desk.open();
    await desk.change({ voice: false });
    await expect(desk.settings()).resolves.toMatchObject({
      keyEnd: "cdef",
      voice: false,
    });
    expect((await desk.say()).status).toBe(409);
    await desk.h.send("POST", "/api/assist/remove", {}, desk.cookie);
    await expect(desk.settings()).resolves.toMatchObject({ keyEnd: null });
  });

  it("send a key only to the address it was given for", async () => {
    const desk = await Desk.open();
    const address = "http://127.0.0.1:9/v1/";
    expect((await desk.change({ address })).status).toBe(400);
    expect((await desk.change({ address, key: "other" })).status).toBe(200);
    await expect(desk.settings()).resolves.toMatchObject({
      address: "http://127.0.0.1:9/v1",
      keyEnd: "",
    });
    expect((await desk.change({ address: "file:///etc" })).status).toBe(400);
  });

  it("refuse a key that does not say which address it is for", async () => {
    // As a page sends it that was opened before another device chose another provider.
    const desk = await Desk.open({ address: "http://127.0.0.1:9/v1" });
    expect((await desk.change({ key: "sk-openai" })).status).toBe(400);
    await expect(desk.settings()).resolves.toMatchObject({
      address: "http://127.0.0.1:9/v1",
      keyEnd: "cdef",
    });
    await desk.change({ key: "sk-openai", address: OPENAI });
    await expect(desk.settings()).resolves.toMatchObject({ address: OPENAI });
  });

  it("can be tested without sending a task, also while the search is off", async () => {
    const desk = await Desk.open();
    await desk.add("Something private");
    const test = async (): Promise<Response> =>
      desk.h.send("POST", "/api/assist/test", {}, desk.cookie);
    expect((await test()).status).toBe(200);
    expect(desk.h.models.asked).toMatchObject([{ text: "test", key: KEY }]);
    await desk.h.send("POST", "/api/assist/remove", {}, desk.cookie);
    expect((await test()).status).toBe(409);
  });
});

describe("speaking", () => {
  it("makes tasks of what was said, with the names that exist", async () => {
    const desk = await Desk.open();
    desk.h.models.heard = "um buy milk tomorrow and call the vet";
    desk.h.models.written = {
      tasks: [
        { ...TASK, when: "tomorrow\n", project: "inbox", labels: ["nobody's"] },
        { ...TASK, title: " Call\nthe vet ", project: "Moon" },
        { ...TASK, title: " " },
      ],
    };
    const answer = await desk.say();
    await expect(answer.json()).resolves.toStrictEqual({
      tasks: [
        { ...TASK, when: "tomorrow", project: "Inbox" },
        { ...TASK, title: "Call the vet" },
      ],
      tidied: true,
    });
    expect(desk.h.models.asked).toMatchObject([
      { model: "gpt-transcribe", key: KEY },
      { model: "gpt-6-luna", text: "um buy milk tomorrow and call the vet" },
    ]);
  });

  it.each([
    ["the model fails", new HttpError(502, "unavailable", "No"), "gpt"],
    ["its answer is none", "nonsense", "gpt"],
    ["it finds nothing to do in them", { tasks: [] }, "gpt"],
    ["there is no model for it", { tasks: [TASK, TASK] }, ""],
  ])("keeps the words when %s", async (_why, written, writingModel) => {
    const desk = await Desk.open({ writingModel });
    desk.h.models.heard = "Buy  milk";
    desk.h.models.written = written;
    await expect((await desk.say()).json()).resolves.toStrictEqual({
      tasks: [TASK],
      tidied: false,
    });
  });

  it("asks nobody about silence", async () => {
    const desk = await Desk.open();
    await expect((await desk.say("")).json()).resolves.toStrictEqual({
      tasks: [],
      tidied: false,
    });
    expect(desk.h.models.asked).toStrictEqual([]);
  });
});

describe("finding by meaning", () => {
  it("finds what means the same, and reads each task once", async () => {
    const desk = await Desk.open({ meaning: true });
    desk.h.models.topics = [
      ["car", "tires"],
      ["milk", "food"],
    ];
    await desk.add("Rotate the tires", "Buy milk", "Water the plants");
    await expect(desk.find("car")).resolves.toStrictEqual(["Rotate the tires"]);
    await expect(desk.find("food")).resolves.toStrictEqual(["Buy milk"]);
    const read = desk.h.models.asked.filter(({ text }) => text.includes("|"));
    expect(read).toHaveLength(1);
    // Only what is new is read.
    await desk.add("Buy bread, any food");
    await desk.find("car");
    expect(desk.h.models.asked.at(-2)?.text).toContain("Buy bread");
    expect(desk.h.models.asked.at(-2)?.text).not.toContain("milk");
  });

  it.each([
    ["it is turned off", "/api/assist", { meaning: false }],
    ["the key is removed", "/api/assist/remove", {}],
  ])("sends and keeps nothing more once %s", async (_why, url, body) => {
    const desk = await Desk.open({ meaning: true });
    await desk.add("Buy milk");
    const { models, store } = desk.h;
    models.meanwhile = async () => desk.h.send("POST", url, body, desk.cookie);
    const answer = await desk.h.send(
      "POST",
      "/api/assist/find",
      { text: "food" },
      desk.cookie,
    );
    expect(answer.status).toBe(409);
    // What was searched for was not sent after the tasks.
    expect(models.asked).toHaveLength(1);
    const { id } = store.users.all()[0] ?? { id: "" };
    expect(store.meanings.of(id)).toHaveLength(0);
  });

  it("compares only what one model said", async () => {
    const desk = await Desk.open({ meaning: true });
    const { models } = desk.h;
    models.topics = [["milk", "food"]];
    await desk.add("Buy milk");
    await desk.find("food");
    await desk.change({ meaningModel: "other" });
    await expect(desk.find("food")).resolves.toStrictEqual(["Buy milk"]);
    expect(models.asked.slice(-2)).toMatchObject([
      { model: "other" },
      { model: "other", text: "food" },
    ]);
  });

  it("leaves out projects that are put away", async () => {
    const desk = await Desk.open({ meaning: true });
    const { models, store, workspace } = desk.h;
    models.topics = [["milk", "food"]];
    await desk.add("Buy milk");
    const { id } = store.users.all()[0] ?? { id: "" };
    const inbox = [...workspace.state(id).project.values()][0];
    vi.spyOn(workspace, "state").mockReturnValue({
      ...workspace.state(id),
      project: new Map(
        inbox === undefined
          ? []
          : [[inbox.id, { ...inbox, archivedAt: "2026-01-01T00:00:00.000Z" }]],
      ),
    });
    await expect(desk.find("food")).resolves.toStrictEqual([]);
    expect(models.asked).toHaveLength(1);
  });

  it("sends nothing before it is turned on, and forgets all once it is off", async () => {
    const desk = await Desk.open();
    await desk.add("Buy milk");
    const find = { text: "food" };
    const refused = await desk.h.send(
      "POST",
      "/api/assist/find",
      find,
      desk.cookie,
    );
    expect(refused.status).toBe(409);
    expect(desk.h.models.asked).toStrictEqual([]);
    await desk.change({ meaning: true });
    desk.h.models.topics = [["milk", "food"]];
    await desk.find("food");
    const { id } = desk.h.store.users.all()[0] ?? { id: "" };
    expect(desk.h.store.meanings.of(id)).not.toHaveLength(0);
    await desk.change({ meaning: false });
    expect(desk.h.store.meanings.of(id)).toHaveLength(0);
  });
});

describe("SecretBox", () => {
  it("opens a secret only for its owner, with the key it was sealed with", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "waymark-box-"));
    const box = new SecretBox(dir);
    expect(box.open("AAAA", "mika")).toBeNull();
    const sealed = box.seal(KEY, "mika");
    expect(new SecretBox(dir).open(sealed, "mika")).toBe(KEY);
    expect(box.open(sealed, "noor")).toBeNull();
    expect(box.open("AAAA", "mika")).toBeNull();
    expect(readFileSync(path.join(dir, "secrets.key"), "utf8")).not.toContain(
      KEY,
    );
    const other = new SecretBox(
      mkdtempSync(path.join(tmpdir(), "waymark-box-")),
    );
    other.seal(KEY, "mika");
    expect(other.open(sealed, "mika")).toBeNull();
  });
});

describe("a key file that cannot be read", () => {
  it("is never replaced, as it opens the keys that are kept", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "waymark-box-"));
    const file = path.join(dir, "secrets.key");
    writeFileSync(file, "damaged");
    const box = new SecretBox(dir);
    expect(() => box.seal(KEY, "mika")).toThrow("cannot read");
    expect(() => box.open("AAAA", "mika")).toThrow("cannot read");
    expect(readFileSync(file, "utf8")).toBe("damaged");
    // A folder in its place cannot be read either.
    const odd = new SecretBox(path.join(dir, "secrets.key"));
    expect(() => odd.seal(KEY, "mika")).toThrow("cannot read");
  });
});

describe("HttpModels", () => {
  let server: Server | null = null;

  afterEach(() => {
    server?.close();
    server = null;
  });

  /** Listen, and answer every request the same way. */
  const provider = async (
    status: number,
    answer: unknown,
    seen: string[] = [],
  ): Promise<{ address: string; key: string }> => {
    const made = createServer((request, response) => {
      const parts: Buffer[] = [];
      request.on("data", (part: Buffer) => parts.push(part));
      request.on("end", () => {
        seen.push(
          `${request.url ?? ""} ${request.headers.authorization ?? ""}`,
          Buffer.concat(parts).toString("utf8"),
        );
        response.writeHead(status, {
          "content-type": "application/json",
          location: "http://127.0.0.1:9/",
        });
        response.end(JSON.stringify(answer));
      });
    });
    server = made;
    await new Promise<void>((resolve) => {
      made.listen(0, "127.0.0.1", resolve);
    });
    const { port } = Harness.addressOf(made);
    return { address: `http://127.0.0.1:${String(port)}/v1`, key: KEY };
  };

  it("sends a recording as a file", async () => {
    const seen: string[] = [];
    const at = await provider(200, { text: " Buy milk " }, seen);
    const recording = {
      bytes: new TextEncoder().encode("sound"),
      type: "audio/mp4",
    };
    await expect(
      new HttpModels().transcribe(at, "hears", recording, "Names: Mika"),
    ).resolves.toBe("Buy milk");
    expect(seen[0]).toBe(`/v1/audio/transcriptions Bearer ${KEY}`);
    expect(seen[1]).toContain('filename="spoken.mp4"');
    expect(seen[1]).toContain("Names: Mika");
  });

  it("has something written", async () => {
    const at = await provider(200, {
      choices: [{ message: { content: "{}" } }],
    });
    const writing = { model: "m", instructions: "i", text: "t", schema: {} };
    await expect(new HttpModels().write(at, writing)).resolves.toBe("{}");
  });

  it("puts numbers back in the order of the texts", async () => {
    const at = await provider(200, {
      data: [
        { index: 1, embedding: [2] },
        { index: 0, embedding: [1] },
      ],
    });
    await expect(
      new HttpModels().embed(at, "m", ["a", "b"]),
    ).resolves.toStrictEqual([Float32Array.from([1]), Float32Array.from([2])]);
    await expect(new HttpModels().embed(at, "m", ["a"])).rejects.toThrow(
      "could not be read",
    );
  });

  it.each([
    [
      [
        { index: 0, embedding: [1] },
        { index: 0, embedding: [2] },
      ],
    ],
    [
      [
        { index: 0, embedding: [1] },
        { index: 1, embedding: [1, 2] },
      ],
    ],
    [
      [
        { index: 0, embedding: [1] },
        { index: 1, embedding: [1e40] },
      ],
    ],
    [
      [
        { index: 0, embedding: [] },
        { index: 1, embedding: [] },
      ],
    ],
  ])("refuses numbers that do not fit the texts: %j", async (data) => {
    const at = await provider(200, { data });
    await expect(new HttpModels().embed(at, "m", ["a", "b"])).rejects.toThrow(
      "could not be read",
    );
  });

  it.each([
    [401, {}, "The API key was refused"],
    [500, {}, "error 500"],
    [302, {}, "could not be reached"],
    [200, { other: true }, "could not be read"],
  ])("says what a %i means", async (status, answer, said) => {
    const at = await provider(status, answer);
    const failed = new HttpModels().embed(at, "m", ["a"]);
    await expect(failed).rejects.toThrow(said);
    await expect(failed).rejects.toMatchObject({ status: 502 });
  });
});
