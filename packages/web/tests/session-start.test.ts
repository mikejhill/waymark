/** @file Tests for who Waymark opens for, with and without a connection (P3). */

import { describe, expect, it } from "vitest";

import {
  findSession,
  LocalUserMemory,
  OfflineError,
  type SessionInfo,
  type SessionUser,
} from "../src/sync/index.ts";

const SAM: SessionUser = { id: "u1", name: "Sam", owner: true };
const ANA: SessionUser = { id: "u2", name: "Ana", owner: false };
const NOW = new Date("2027-01-10T12:00:00.000Z");
const UNTIL = "2027-02-01T00:00:00.000Z";

/** The server's word that someone, or nobody, is signed in. */
function session(user: SessionUser | null): SessionInfo {
  return {
    setupRequired: false,
    resetsByEmail: false,
    user,
    expiresAt: user === null ? null : UNTIL,
  };
}

/** A browser's local storage, holding what is given. */
function storage(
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
function memoryOf(user: SessionUser | null, now = NOW): LocalUserMemory {
  const kept = storage();
  const memory = new LocalUserMemory(
    () => kept,
    () => now,
  );
  memory.keep(session(user));
  return memory;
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
    const memory = memoryOf(null);
    const server = new Server(session(SAM));
    expect((await findSession(server, memory)).user).toStrictEqual(SAM);
    expect(memory.read()).toStrictEqual(SAM);
    expect(server.resumed).toBeNull();
  });

  it("goes on as whoever was signed in when the server is out of reach", async () => {
    const server = new Server(null);
    expect(await findSession(server, memoryOf(SAM))).toStrictEqual({
      setupRequired: false,
      resetsByEmail: false,
      user: SAM,
    });
    expect(server.resumed).toStrictEqual(SAM);
  });

  it("needs the server once the session would have ended", async () => {
    const memory = memoryOf(SAM, new Date("2027-02-01T00:00:01.000Z"));
    await expect(findSession(new Server(null), memory)).rejects.toBeInstanceOf(
      OfflineError,
    );
  });

  it("goes on as who signed in from another tab while the server was asked", async () => {
    const memory = memoryOf(SAM);
    const server = new Server(null);
    const found = findSession(server, memory);
    memory.keep(session(ANA));
    expect((await found).user).toStrictEqual(ANA);
    expect(server.resumed).toStrictEqual(ANA);
    // The tab that Sam had open hears that Sam is signed out.
    memory.forget(SAM);
    expect(memory.read()).toStrictEqual(ANA);
    memory.forget(ANA);
    expect(memory.read()).toBeNull();
  });

  it("asks again when someone signed in from another tab before the answer came", async () => {
    const memory = memoryOf(SAM);
    const answers = [session(SAM), session(ANA)];
    const server = {
      session: async () => Promise.resolve(answers.shift() ?? session(null)),
      resume: () => undefined,
    };
    const found = findSession(server, memory);
    memory.keep(session(ANA));
    expect((await found).user).toStrictEqual(ANA);
    expect(memory.read()).toStrictEqual(ANA);
  });

  it("needs the server when nobody was", async () => {
    await expect(
      findSession(new Server(null), memoryOf(null)),
    ).rejects.toBeInstanceOf(OfflineError);
  });

  it("forgets someone whose session ended", async () => {
    const memory = memoryOf(SAM);
    const server = new Server(session(null));
    expect((await findSession(server, memory)).user).toBeNull();
    expect(memory.read()).toBeNull();
  });

  it("remembers nobody when the browser keeps nothing, or something else", () => {
    const refusing = new LocalUserMemory(() => {
      throw new Error("SecurityError");
    });
    refusing.keep(session(SAM));
    expect(refusing.read()).toBeNull();
    for (const text of ["{", "7", '{"user":{"id":"u1"}}']) {
      const odd = storage([["waymark.user", text]]);
      expect(new LocalUserMemory(() => odd).read()).toBeNull();
    }
  });
});
