/** @file Owner setup, sign-in, sessions, and sign-in throttling. */

import { createHash, randomBytes, randomUUID } from "node:crypto";

import { HttpError } from "../shared/errors.js";
import type { Clock } from "../shared/clock.js";
import type { SqliteStore, UserRecord } from "../store/index.js";

import { hashPassword, verifyPassword } from "./password.js";

/** A signed-in user's public details. */
export interface SessionUser {
  readonly id: string;
  readonly name: string;
}

/** A new session: the token goes in a cookie, and is stored only as a hash. */
export interface NewSession {
  readonly token: string;
  readonly expiresAt: Date;
  readonly user: SessionUser;
}

/** Called inside the transaction that creates a user, to seed their workspace. */
export type UserInitializer = (userId: string) => void;

const SESSION_DAYS = 30;
const MIN_PASSWORD = 10;
const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

/** Hash a session token for storage. */
function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("base64url");
}

/** Sign-in and sessions for one instance. */
export class AuthService {
  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #initialize: UserInitializer;
  readonly #failures = new Map<string, number[]>();

  constructor(store: SqliteStore, clock: Clock, initialize: UserInitializer) {
    this.#store = store;
    this.#clock = clock;
    this.#initialize = initialize;
  }

  /** True until the first user (the owner) exists. */
  setupRequired(): boolean {
    return this.#store.countUsers() === 0;
  }

  /**
   * Create the owner account and sign in. Only allowed while no user exists.
   * @throws HttpError when setup is already done or the details are not acceptable.
   */
  async setup(name: string, password: string): Promise<NewSession> {
    const trimmed = name.trim();
    if (trimmed === "" || trimmed.length > 60) {
      throw new HttpError(
        400,
        "badRequest",
        "Enter a name of 1 to 60 characters",
      );
    }
    if (password.length < MIN_PASSWORD) {
      throw new HttpError(
        400,
        "badRequest",
        `Use a password of at least ${String(MIN_PASSWORD)} characters`,
      );
    }
    const passwordHash = await hashPassword(password);
    const user: UserRecord = {
      id: randomUUID(),
      name: trimmed,
      passwordHash,
      createdAt: this.#clock.now().toISOString(),
      rev: 0,
    };
    this.#store.transaction(() => {
      if (!this.setupRequired()) {
        throw new HttpError(
          409,
          "conflict",
          "This server already has an owner; sign in instead",
        );
      }
      this.#store.insertUser(user);
      this.#initialize(user.id);
    });
    return this.#createSession(user);
  }

  /**
   * Check a name and password and start a session.
   * @throws HttpError when the details are wrong or there were too many recent failures.
   */
  async signIn(
    name: string,
    password: string,
    client: string,
  ): Promise<NewSession> {
    const key = `${name.trim().toLowerCase()}|${client}`;
    if (this.#recentFailures(key) >= MAX_FAILURES) {
      throw new HttpError(
        429,
        "tooManyRequests",
        "Too many failed sign-ins; wait 15 minutes and try again",
      );
    }
    const user = this.#store.findUser({ name: name.trim() });
    const valid =
      user !== null && (await verifyPassword(password, user.passwordHash));
    if (user === null || !valid) {
      this.#failures.set(key, [
        ...(this.#failures.get(key) ?? []),
        this.#clock.now().getTime(),
      ]);
      throw new HttpError(
        401,
        "unauthorized",
        "The name or password is not right",
      );
    }
    this.#failures.delete(key);
    return this.#createSession(user);
  }

  /** Failures for a key inside the throttling window. */
  #recentFailures(key: string): number {
    const since = this.#clock.now().getTime() - FAILURE_WINDOW_MS;
    const recent = (this.#failures.get(key) ?? []).filter(
      (time) => time > since,
    );
    this.#failures.set(key, recent);
    return recent.length;
  }

  /** Store a new session for a user. */
  #createSession(user: UserRecord): NewSession {
    const token = randomBytes(32).toString("base64url");
    const now = this.#clock.now();
    const expiresAt = new Date(
      now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000,
    );
    this.#store.insertSession(
      tokenHash(token),
      user.id,
      now.toISOString(),
      expiresAt.toISOString(),
    );
    return { token, expiresAt, user: { id: user.id, name: user.name } };
  }

  /** The user a session token belongs to, or null when it is unknown or expired. */
  authenticate(token: string | undefined): SessionUser | null {
    if (token === undefined || token === "") {
      return null;
    }
    const session = this.#store.findSession(tokenHash(token));
    if (
      session === null ||
      session.expiresAt < this.#clock.now().toISOString()
    ) {
      return null;
    }
    const user = this.#store.findUser({ id: session.userId });
    return user === null ? null : { id: user.id, name: user.name };
  }

  /** End a session. */
  signOut(token: string | undefined): void {
    if (token !== undefined) {
      this.#store.deleteSession(tokenHash(token));
    }
  }

  /** Remove expired sessions. */
  cleanUp(): void {
    this.#store.deleteExpiredSessions(this.#clock.now().toISOString());
  }
}
