/** @file Decide who Waymark opens for: whom the server says is signed in, or, without a connection, whoever was (P3). */

import type {
  SessionInfo,
  SessionUser,
  Transport,
  UserMemory,
} from "./ports.js";

const KEY = "waymark.user";

/** How long the server has to say who is signed in when someone is remembered here. */
const PATIENCE_MS = 4_000;
/** How long it has when nothing can be shown without it. */
const LONG_PATIENCE_MS = 30_000;

/** Whether a value read back from the device is a user. */
function isUser(value: unknown): value is SessionUser {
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
function userIn(value: unknown, now: Date): SessionUser | null {
  return typeof value === "object" &&
    value !== null &&
    "user" in value &&
    isUser(value.user) &&
    "expiresAt" in value &&
    typeof value.expiresAt === "string" &&
    value.expiresAt > now.toISOString()
    ? value.user
    : null;
}

/** Remembers the user in the browser's local storage, which it can refuse or lose. */
export class LocalUserMemory implements UserMemory {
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
      const value: unknown = JSON.parse(this.#storage().getItem(KEY) ?? "null");
      return userIn(value, this.#now());
    } catch {
      return null;
    }
  }

  /** Remember who is signed in, or that nobody is. */
  keep({ user, expiresAt }: Pick<SessionInfo, "user" | "expiresAt">): void {
    try {
      if (user === null) {
        this.#storage().removeItem(KEY);
      } else {
        this.#storage().setItem(KEY, JSON.stringify({ user, expiresAt }));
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
}

/**
 * Find out who is signed in. When the server cannot say, that is whoever was signed in here
 * last: only their data is on the device, and the server checks the session with the first sync.
 * @throws OfflineError or ServerError when it cannot say and nobody is remembered.
 */
export async function findSession(
  transport: Pick<Transport, "session" | "resume">,
  memory: UserMemory,
): Promise<Pick<SessionInfo, "setupRequired" | "resetsByEmail" | "user">> {
  const before = memory.read();
  try {
    const session = await transport.session(
      before === null ? LONG_PATIENCE_MS : PATIENCE_MS,
    );
    if (memory.read()?.id !== before?.id) {
      // Someone signed in or out from another tab, so this answer may be from before.
      return await findSession(transport, memory);
    }
    memory.keep(session);
    return session;
  } catch (error: unknown) {
    // Read again: someone else may have signed in from another tab meanwhile.
    const last = memory.read();
    if (last === null) {
      throw error;
    }
    transport.resume(last);
    return { setupRequired: false, resetsByEmail: false, user: last };
  }
}
