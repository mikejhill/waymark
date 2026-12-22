/** @file Owner setup, sign-in, sessions, and sign-in throttling. */

import { randomUUID } from "node:crypto";

import { HttpError } from "../shared/errors.js";
import type { Clock } from "../shared/clock.js";
import { hashSecret, newSecret } from "../shared/secret.js";
import type { SqliteStore, UserRecord } from "../store/index.js";

import { hashPassword, verifyPassword } from "./password.js";

/** A signed-in user's public details. */
export interface SessionUser {
  readonly id: string;
  readonly name: string;
  /** True for the account that set the server up. */
  readonly owner: boolean;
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
/** How many names and places to remember wrong passwords for. */
const MAX_TRACKED = 10_000;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

/** What a session tells the client about its user. */
function sessionUser({ id, name, owner }: UserRecord): SessionUser {
  return { id, name, owner };
}

/** Sign-in and sessions for one instance. */
export class AuthService {
  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #initialize: UserInitializer;
  readonly #overHttps: boolean;
  readonly #failures = new Map<string, number[]>();

  /** @param overHttps - Whether browsers reach this server over HTTPS only. */
  constructor(
    store: SqliteStore,
    clock: Clock,
    initialize: UserInitializer,
    overHttps: boolean,
  ) {
    this.#store = store;
    this.#clock = clock;
    this.#initialize = initialize;
    this.#overHttps = overHttps;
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
    const user = await this.#newUser(name, password, true);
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
   * Create an account with an invite, which is then used up, and sign in.
   * @throws HttpError when the invite is not valid, the name is taken, or the details are not acceptable.
   */
  async join(
    invite: string,
    name: string,
    password: string,
  ): Promise<NewSession> {
    const hash = hashSecret(invite);
    // Checked before the slow password hash, and again when the invite is used.
    this.#requireInvite(hash);
    const user = await this.#newUser(name, password, false);
    this.#store.transaction(() => {
      this.#requireInvite(hash);
      if (this.#store.findUser({ name: user.name }) !== null) {
        throw new HttpError(
          409,
          "conflict",
          "Someone here already has that name; choose another",
        );
      }
      this.#store.deleteInvite(hash);
      this.#store.insertUser(user);
      this.#initialize(user.id);
    });
    return this.#createSession(user);
  }

  /** Throw unless the invite can be used now. */
  #requireInvite(hash: string): void {
    if (!this.#store.hasInvite(hash, this.#clock.now().toISOString())) {
      throw new HttpError(
        403,
        "forbidden",
        "This invite was used or has expired; ask for a new one",
      );
    }
  }

  /** Check a new account's details and build its record. */
  async #newUser(
    name: string,
    password: string,
    owner: boolean,
  ): Promise<UserRecord> {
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
    return {
      id: randomUUID(),
      name: trimmed,
      passwordHash: await hashPassword(password),
      createdAt: this.#clock.now().toISOString(),
      rev: 0,
      owner,
    };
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
    // Names are at most 60 characters, so a longer one only takes up room.
    const account = name.trim().toLowerCase().slice(0, 60);
    const key = `${account}|${client.slice(0, 60)}`;
    if (this.#recentFailures(key) >= MAX_FAILURES) {
      throw new HttpError(
        429,
        "tooManyRequests",
        "Too many failed sign-ins; wait 15 minutes and try again",
      );
    }
    // Counted before the slow check, so that guesses sent all at once count too.
    this.#countFailure(key);
    const user = this.#store.findUser({ name: name.trim() });
    const valid =
      user !== null && (await verifyPassword(password, user.passwordHash));
    if (user === null || !valid) {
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
    if (recent.length === 0) {
      this.#failures.delete(key);
    } else {
      this.#failures.set(key, recent);
    }
    return recent.length;
  }

  /** Remember a failure, forgetting the oldest name and place when there are too many. */
  #countFailure(key: string): void {
    const times = this.#failures.get(key) ?? [];
    this.#failures.delete(key);
    this.#failures.set(key, [...times, this.#clock.now().getTime()]);
    const [oldest] = this.#failures.keys();
    if (this.#failures.size > MAX_TRACKED && oldest !== undefined) {
      this.#failures.delete(oldest);
    }
  }

  /** Store a new session for a user. */
  #createSession(user: UserRecord): NewSession {
    const token = newSecret();
    const now = this.#clock.now();
    const expiresAt = new Date(
      now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000,
    );
    this.#store.insertSession(
      this.#sessionHash(token),
      user.id,
      now.toISOString(),
      expiresAt.toISOString(),
    );
    return { token, expiresAt, user: sessionUser(user) };
  }

  /**
   * What a session is stored under. One that began on plain HTTP may have been overheard, so over
   * HTTPS its token is worth nothing.
   */
  #sessionHash(token: string): string {
    return hashSecret(this.#overHttps ? `https ${token}` : token);
  }

  /** The user a session token belongs to, or null when it is unknown or expired. */
  authenticate(token: string | undefined): SessionUser | null {
    return this.session(token)?.user ?? null;
  }

  /** Whose session a token is and when it ends, or null when it is unknown or expired. */
  session(
    token: string | undefined,
  ): { readonly user: SessionUser; readonly expiresAt: string } | null {
    if (token === undefined || token === "") {
      return null;
    }
    const session = this.#store.findSession(this.#sessionHash(token));
    if (
      session === null ||
      session.expiresAt < this.#clock.now().toISOString()
    ) {
      return null;
    }
    const user = this.#store.findUser({ id: session.userId });
    return user === null
      ? null
      : { user: sessionUser(user), expiresAt: session.expiresAt };
  }

  /** End a session. */
  signOut(token: string | undefined): void {
    if (token !== undefined) {
      this.#store.deleteSession(this.#sessionHash(token));
    }
  }

  /** Remove expired sessions, and failures too old to count. */
  cleanUp(): void {
    for (const key of [...this.#failures.keys()]) {
      this.#recentFailures(key);
    }
    this.#store.deleteExpiredSessions(this.#clock.now().toISOString());
  }
}
