/** @file Tests for who Waymark opens for, with and without a connection (P3). */

import { describe, expect, it } from "vitest";

import {
  SessionStart,
  LocalUserMemory,
  OfflineError,
  type SessionInfo,
  type SessionUser,
} from "../src/sync/index.ts";

/** Makes sessions, and what a device remembers of them. */
class Sessions {
  static readonly sam: SessionUser = { id: "u1", name: "Sam", owner: true };
  static readonly ana: SessionUser = { id: "u2", name: "Ana", owner: false };
  static readonly #now = new Date("2027-01-10T12:00:00.000Z");
  static readonly #until = "2027-02-01T00:00:00.000Z";

  /** The server's word that someone, or nobody, is signed in. */
  static session(user: SessionUser | null): SessionInfo {
    return {
      setupRequired: false,
      resetsByEmail: false,
      user,
      expiresAt: user === null ? null : Sessions.#until,
    };
  }

  /** A browser's local storage, holding what is given. */
  static storage(
    entries: readonly (readonly [string, string])[] = [],
  ): Storage {
    const values = new Map(entries);
    return {
      get length() {
        return values.size;
      },
      clear: () => {
        values.clear();
      },
      key: (index) => [...values.keys()][index] ?? null,
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        values.set(key, value);
      },
      removeItem: (key) => {
        values.delete(key);
      },
    };
  }

  /** A memory over storage of its own. */
  static memoryOf(
    user: SessionUser | null,
    now = Sessions.#now,
  ): LocalUserMemory {
    const kept = Sessions.storage();
    const memory = new LocalUserMemory(
      () => kept,
      () => now,
    );
    memory.keep(Sessions.session(user));
    return memory;
  }
}

/** A server that answers, or that cannot be reached. */
class Server {
  resumed: SessionUser | null = null;
  readonly #answer: SessionInfo | null;

  constructor(answer: SessionInfo | null) {
    this.#answer = answer;
  }

  /** The answer, if there is one. */
  session(): Promise<SessionInfo> {
    return this.#answer === null
      ? Promise.reject(new OfflineError("Can't reach the server"))
      : Promise.resolve(this.#answer);
  }

  /** Note who goes on. */
  resume(user: SessionUser): void {
    this.resumed = user;
  }
}

describe("opening Waymark", () => {
  it("remembers who the server says is signed in", async () => {
    const memory = Sessions.memoryOf(null);
    const server = new Server(Sessions.session(Sessions.sam));
    expect((await SessionStart.find(server, memory)).user).toStrictEqual(
      Sessions.sam,
    );
    expect(memory.read()).toStrictEqual(Sessions.sam);
    expect(server.resumed).toBeNull();
  });

  it("goes on as whoever was signed in when the server is out of reach", async () => {
    const server = new Server(null);
    expect(
      await SessionStart.find(server, Sessions.memoryOf(Sessions.sam)),
    ).toStrictEqual({
      setupRequired: false,
      resetsByEmail: false,
      user: Sessions.sam,
    });
    expect(server.resumed).toStrictEqual(Sessions.sam);
  });

  it("needs the server where someone else may be signed in by now", async () => {
    const server = new Server(null);
    await expect(
      SessionStart.find(server, Sessions.memoryOf(Sessions.sam), false),
    ).rejects.toBeInstanceOf(OfflineError);
    expect(server.resumed).toBeNull();
  });

  it("needs the server once the session would have ended", async () => {
    const memory = Sessions.memoryOf(
      Sessions.sam,
      new Date("2027-02-01T00:00:01.000Z"),
    );
    await expect(
      SessionStart.find(new Server(null), memory),
    ).rejects.toBeInstanceOf(OfflineError);
  });

  it("goes on as who signed in from another tab while the server was asked", async () => {
    const memory = Sessions.memoryOf(Sessions.sam);
    const server = new Server(null);
    const found = SessionStart.find(server, memory);
    memory.keep(Sessions.session(Sessions.ana));
    expect((await found).user).toStrictEqual(Sessions.ana);
    expect(server.resumed).toStrictEqual(Sessions.ana);
    // The tab that Sam had open hears that Sam is signed out.
    memory.forget(Sessions.sam);
    expect(memory.read()).toStrictEqual(Sessions.ana);
    memory.forget(Sessions.ana);
    expect(memory.read()).toBeNull();
  });

  it("asks again when someone signed in from another tab before the answer came", async () => {
    const memory = Sessions.memoryOf(Sessions.sam);
    const answers = [
      Sessions.session(Sessions.sam),
      Sessions.session(Sessions.ana),
    ];
    const server = {
      session: async () =>
        Promise.resolve(answers.shift() ?? Sessions.session(null)),
      resume: () => undefined,
    };
    const found = SessionStart.find(server, memory);
    memory.keep(Sessions.session(Sessions.ana));
    expect((await found).user).toStrictEqual(Sessions.ana);
    expect(memory.read()).toStrictEqual(Sessions.ana);
  });

  it("needs the server when nobody was", async () => {
    await expect(
      SessionStart.find(new Server(null), Sessions.memoryOf(null)),
    ).rejects.toBeInstanceOf(OfflineError);
  });

  it("forgets someone whose session ended", async () => {
    const memory = Sessions.memoryOf(Sessions.sam);
    const server = new Server(Sessions.session(null));
    expect((await SessionStart.find(server, memory)).user).toBeNull();
    expect(memory.read()).toBeNull();
  });

  it("remembers nobody when the browser keeps nothing, or something else", () => {
    const refusing = new LocalUserMemory(() => {
      throw new Error("SecurityError");
    });
    refusing.keep(Sessions.session(Sessions.sam));
    expect(refusing.read()).toBeNull();
    for (const text of ["{", "7", '{"user":{"id":"u1"}}']) {
      const odd = Sessions.storage([["waymark.user", text]]);
      expect(new LocalUserMemory(() => odd).read()).toBeNull();
    }
  });
});
