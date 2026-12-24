/** @file Sessions: which devices are signed in, and ending them. */

import { randomUUID } from "node:crypto";

import type { Clock } from "../shared/clock.js";
import { HttpError } from "../shared/errors.js";
import { hashSecret, newSecret } from "../shared/secret.js";
import type { SessionRecord, SqliteStore } from "../store/index.js";

import type { Place } from "./place.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const SESSION_MS = 30 * DAY_MS;
/** How exactly the last use is known; writing it on every request would be waste. */
const SEEN_STEP_MS = 5 * 60 * 1000;
/** How long giving the password counts for steps that ask for it. */
const CONFIRMED_MS = 15 * 60 * 1000;

/** A token for the cookie, and when it ends; only the token's hash is stored. */
export interface SessionToken {
  readonly token: string;
  readonly expiresAt: Date;
}

/** A device that is signed in, as its user sees it. */
export interface Device extends Place {
  readonly id: string;
  readonly createdAt: string;
  readonly lastSeenAt: string;
  /** True for the one that asks. */
  readonly current: boolean;
}

/** Begins, finds, lists, and ends sessions. */
export class Sessions {
  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #overHttps: boolean;

  /** @param overHttps - Whether browsers reach this server over HTTPS only. */
  constructor(store: SqliteStore, clock: Clock, overHttps: boolean) {
    this.#store = store;
    this.#clock = clock;
    this.#overHttps = overHttps;
  }

  /**
   * What a session is stored under. One that began on plain HTTP may have been overheard, so over
   * HTTPS its token is worth nothing.
   */
  #hash(token: string): string {
    return hashSecret(this.#overHttps ? `https ${token}` : token);
  }

  /**
   * Begin a session for someone who just proved who they are.
   * @param userId - Who that is.
   * @param place - Where they are.
   * @param confirmedAt - When they gave the password; now, if left out.
   */
  begin(userId: string, place: Place, confirmedAt?: Date): SessionToken {
    const token = newSecret();
    const now = this.#clock.now();
    const expiresAt = new Date(now.getTime() + SESSION_MS);
    this.#store.insertSession({
      id: randomUUID(),
      tokenHash: this.#hash(token),
      userId,
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      lastSeenAt: now.toISOString(),
      confirmedAt: (confirmedAt ?? now).toISOString(),
      ...place,
    });
    return { token, expiresAt };
  }

  /** The session a token stands for, noting its use; or null when it is unknown or over. */
  find(token: string | undefined, place: Place): SessionRecord | null {
    if (token === undefined || token === "") {
      return null;
    }
    const session = this.#store.findSession(this.#hash(token));
    const now = this.#clock.now();
    if (session === null || session.expiresAt < now.toISOString()) {
      return null;
    }
    const since = new Date(now.getTime() - SEEN_STEP_MS).toISOString();
    if (session.lastSeenAt <= since || session.address === "") {
      this.#store.setSessionSeen(session.id, now.toISOString(), place);
    }
    return session;
  }

  /** Whether the password was given in a session lately. */
  isConfirmed({ confirmedAt }: SessionRecord): boolean {
    const since = new Date(this.#clock.now().getTime() - CONFIRMED_MS);
    return confirmedAt > since.toISOString();
  }

  /** Note that the password was given in a session. */
  confirm(id: string): void {
    this.#store.setSessionConfirmed(id, this.#clock.now().toISOString());
  }

  /** The devices a user is signed in on: the one that asks, then the last used first. */
  list({ userId, id }: SessionRecord): Device[] {
    return this.#store
      .sessions(userId, this.#clock.now().toISOString())
      .map((session) => ({
        id: session.id,
        createdAt: session.createdAt,
        lastSeenAt: session.lastSeenAt,
        address: session.address,
        device: session.device,
        current: session.id === id,
      }))
      .sort((a, b) => Number(b.current) - Number(a.current));
  }

  /** End the session a token stands for. */
  signOut(token: string): void {
    const session = this.#store.findSession(this.#hash(token));
    if (session !== null) {
      this.#store.deleteSession(session.userId, session.id);
    }
  }

  /**
   * Where one of a user's devices was last used.
   * @throws HttpError when it is not signed in.
   */
  placeOf(userId: string, id: string): Place {
    const session = this.#store
      .sessions(userId, this.#clock.now().toISOString())
      .find((one) => one.id === id);
    if (session === undefined) {
      throw new HttpError(404, "notFound", "That device is signed out already");
    }
    return { address: session.address, device: session.device };
  }

  /**
   * Throw when a session ended while something slow was going on in it, or its token was replaced
   * because the password changed: whoever copied that token is out.
   * @throws HttpError that signs the device out.
   */
  requireStillThere({ tokenHash }: SessionRecord): void {
    const now = this.#clock.now().toISOString();
    const session = this.#store.findSession(tokenHash);
    if (session === null || session.expiresAt < now) {
      throw new HttpError(401, "unauthorized", "Sign in to continue");
    }
  }

  /** End all of a user's sessions, with their notifications. */
  endAll(userId: string): void {
    this.#store.deleteOtherSessions(
      userId,
      "",
      this.#clock.now().toISOString(),
    );
  }

  /** End one of a user's sessions, with its notifications. */
  end(userId: string, id: string): void {
    this.#store.deleteSession(userId, id);
  }

  /**
   * End every session of a user but one, whose token is replaced: whoever copied it is out too.
   * @returns The new token, and how many sessions ended.
   */
  endOthers({
    userId,
    id,
    expiresAt,
  }: SessionRecord): SessionToken & { readonly ended: number } {
    const token = newSecret();
    const ended = this.#store.deleteOtherSessions(
      userId,
      id,
      this.#clock.now().toISOString(),
    );
    this.#store.setSessionToken(id, this.#hash(token));
    return { token, expiresAt: new Date(expiresAt), ended };
  }

  /** Forget sessions that are over. */
  cleanUp(): void {
    this.#store.deleteExpiredSessions(this.#clock.now().toISOString());
  }
}
