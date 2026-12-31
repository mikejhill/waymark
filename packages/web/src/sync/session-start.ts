/** @file Decide who Waymark opens for: whom the server says is signed in, or, without a connection, whoever was (P3). */

import type {
  SessionInfo,
  SessionUser,
  SignInApi,
  UserMemory,
} from "./ports.ts";

/** Remembers the user in the browser's local storage, which it can refuse or lose. */
export class LocalUserMemory implements UserMemory {
  static readonly #key = "waymark.user";

  readonly #storage: () => Storage;
  readonly #now: () => Date;

  constructor(
    storage: () => Storage = () => globalThis.localStorage,
    now: () => Date = () => new Date(),
  ) {
    this.#storage = storage;
    this.#now = now;
  }

  /** Who was signed in here last, until their session ends. */
  read(): SessionUser | null {
    try {
      const value: unknown = JSON.parse(
        this.#storage().getItem(LocalUserMemory.#key) ?? "null",
      );
      return LocalUserMemory.#userIn(value, this.#now());
    } catch {
      return null;
    }
  }

  /** Remember who is signed in, or that nobody is. */
  keep({ user, expiresAt }: Pick<SessionInfo, "user" | "expiresAt">): void {
    try {
      if (user === null) {
        this.#storage().removeItem(LocalUserMemory.#key);
      } else {
        this.#storage().setItem(
          LocalUserMemory.#key,
          JSON.stringify({ user, expiresAt }),
        );
      }
    } catch {
      // Without it, Waymark opens only with a connection.
    }
  }

  /** Forget someone, unless another one is remembered by now. */
  forget(user: SessionUser): void {
    if (this.read()?.id === user.id) {
      this.keep({ user: null, expiresAt: null });
    }
  }

  /** Whether a value read back from the device is a user. */
  static #isUser(value: unknown): value is SessionUser {
    return (
      typeof value === "object" &&
      value !== null &&
      "id" in value &&
      typeof value.id === "string" &&
      "name" in value &&
      typeof value.name === "string" &&
      "owner" in value &&
      typeof value.owner === "boolean"
    );
  }

  /** The user in what was kept, unless their session has ended. */
  static #userIn(value: unknown, now: Date): SessionUser | null {
    return typeof value === "object" &&
      value !== null &&
      "user" in value &&
      LocalUserMemory.#isUser(value.user) &&
      "expiresAt" in value &&
      typeof value.expiresAt === "string" &&
      value.expiresAt > now.toISOString()
      ? value.user
      : null;
  }
}

/** Finds out who is signed in when the app starts. */
export class SessionStart {
  /** How long the server has to say who is signed in when someone is remembered here. */
  static readonly #patienceMs = 4_000;
  /** How long it has when nothing can be shown without it. */
  static readonly #longPatienceMs = 30_000;

  /**
   * Find out who is signed in. When the server cannot say, that is whoever was signed in here
   * last: only their data is on the device, and the server checks the session with the first sync.
   * @param server - What to ask.
   * @param memory - Who was signed in on this device.
   * @param canResume - Whether that is safe: not where another program decides who is signed in, and
   * someone else may be by now.
   * @throws OfflineError or ServerError when it cannot say and nobody is remembered.
   */
  static async find(
    server: Pick<SignInApi, "session" | "resume">,
    memory: UserMemory,
    canResume = true,
  ): Promise<Pick<SessionInfo, "setupRequired" | "resetsByEmail" | "user">> {
    const before = memory.read();
    try {
      const session = await server.session(
        before === null || !canResume
          ? SessionStart.#longPatienceMs
          : SessionStart.#patienceMs,
      );
      if (memory.read()?.id !== before?.id) {
        // Someone signed in or out from another tab, so this answer may be from before.
        return await SessionStart.find(server, memory, canResume);
      }
      memory.keep(session);
      return session;
    } catch (error: unknown) {
      // Read again: someone else may have signed in from another tab meanwhile.
      const last = memory.read();
      if (last === null || !canResume) {
        throw error;
      }
      server.resume(last);
      return { setupRequired: false, resetsByEmail: false, user: last };
    }
  }
}
