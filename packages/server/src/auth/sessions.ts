/** @file Sessions: which devices are signed in, and ending them. */

import { randomUUID } from "node:crypto";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import { Secrets } from "../shared/secret.ts";
import type { SessionRecord, SqliteStore } from "../store/index.ts";
import type { Place } from "./place.ts";

/** A token for the cookie, and when it ends; only the token's hash is stored. */
export interface SessionToken {
  readonly token: string;
  readonly expiresAt: Date;
}

/** A device that is signed in, as its user sees it. */
export interface Device extends Place {
  readonly id: string;
  /** Where it signed in; empty when that was before this was kept. */
  readonly firstAddress: string;
  readonly createdAt: string;
  /** When it is signed out by itself. */
  readonly expiresAt: string;
  readonly lastSeenAt: string;
  /** True for the one that asks. */
  readonly current: boolean;
}

/** What `Sessions` works with. */
export interface SessionsDependencies {
  readonly store: SqliteStore;
  readonly clock: Clock;
  /** Whether browsers reach this server over HTTPS only. */
  readonly overHttps: boolean;
}

/** Begins, finds, lists, and ends sessions. */
export class Sessions {
  static readonly #dayMs = 24 * 60 * 60 * 1000;
  static readonly #sessionMs = 30 * Sessions.#dayMs;
  /** How exactly the last use is known; writing it on every request would be waste. */
  static readonly #seenStepMs = 5 * 60 * 1000;
  /** How long giving the password counts for steps that ask for it. */
  static readonly #confirmedMs = 15 * 60 * 1000;

  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #overHttps: boolean;

  constructor({ store, clock, overHttps }: SessionsDependencies) {
    this.#store = store;
    this.#clock = clock;
    this.#overHttps = overHttps;
  }

  /**
   * What a session is stored under. One that began on plain HTTP may have been overheard, so over
   * HTTPS its token is worth nothing.
   */
  #hash(token: string): string {
    return Secrets.hash(this.#overHttps ? `https ${token}` : token);
  }

  /**
   * Begin a session for someone who just proved who they are.
   * @param userId - Who that is.
   * @param place - Where they are.
   * @param confirmedAt - When they gave the password; now, if left out.
   */
  begin(userId: string, place: Place, confirmedAt?: Date): SessionToken {
    const token = Secrets.create();
    const now = this.#clock.now();
    const expiresAt = new Date(now.getTime() + Sessions.#sessionMs);
    this.#store.sessions.insert({
      id: randomUUID(),
      tokenHash: this.#hash(token),
      userId,
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      lastSeenAt: now.toISOString(),
      confirmedAt: (confirmedAt ?? now).toISOString(),
      firstAddress: place.address,
      ...place,
    });
    return { token, expiresAt };
  }

  /**
   * The session a token stands for, noting its use; or null when it is unknown or over.
   * @param token - What the browser sent.
   * @param place - Where it is.
   * @param userId - Whose it has to be, if that is known; anyone else's is left as it is.
   */
  find(
    token: string | undefined,
    place: Place,
    userId?: string,
  ): SessionRecord | null {
    if (token === undefined || token === "") {
      return null;
    }
    const session = this.#store.sessions.find(this.#hash(token));
    const now = this.#clock.now();
    if (
      session === null ||
      session.expiresAt < now.toISOString() ||
      (userId !== undefined && session.userId !== userId)
    ) {
      return null;
    }
    const since = new Date(now.getTime() - Sessions.#seenStepMs).toISOString();
    if (session.lastSeenAt <= since || session.address !== place.address) {
      // A request that does not say what sent it is no reason to forget the device.
      const device = place.device === "" ? session.device : place.device;
      this.#store.sessions.setSeen(session.id, now.toISOString(), {
        address: place.address,
        device,
      });
    }
    return session;
  }

  /** Whether the password was given in a session lately. */
  isConfirmed({ confirmedAt }: SessionRecord): boolean {
    const since = new Date(this.#clock.now().getTime() - Sessions.#confirmedMs);
    return confirmedAt > since.toISOString();
  }

  /** Note that the password was given in a session. */
  confirm(id: string): void {
    this.#store.sessions.setConfirmed(id, this.#clock.now().toISOString());
  }

  /** The devices a user is signed in on: the one that asks, then the last used first. */
  list({ userId, id }: SessionRecord): Device[] {
    return this.#store.sessions
      .of(userId, this.#clock.now().toISOString())
      .map((session) => ({
        id: session.id,
        firstAddress: session.firstAddress,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        lastSeenAt: session.lastSeenAt,
        address: session.address,
        device: session.device,
        current: session.id === id,
      }))
      .sort((a, b) => Number(b.current) - Number(a.current));
  }

  /** End the session a token stands for. */
  signOut(token: string): void {
    const session = this.#store.sessions.find(this.#hash(token));
    if (session !== null) {
      this.#store.sessions.delete(session.userId, session.id);
    }
  }

  /**
   * Where one of a user's devices was last used.
   * @throws HttpError when it is not signed in.
   */
  placeOf(userId: string, id: string): Place {
    const session = this.#store.sessions
      .of(userId, this.#clock.now().toISOString())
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
    const session = this.#store.sessions.find(tokenHash);
    if (session === null || session.expiresAt < now) {
      throw new HttpError(401, "unauthorized", "Sign in to continue");
    }
  }

  /** End all of a user's sessions, with their notifications. */
  endAll(userId: string): void {
    this.#store.sessions.deleteOthers(
      userId,
      "",
      this.#clock.now().toISOString(),
    );
  }

  /** End one of a user's sessions, with its notifications. */
  end(userId: string, id: string): void {
    this.#store.sessions.delete(userId, id);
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
    const token = Secrets.create();
    const ended = this.#store.sessions.deleteOthers(
      userId,
      id,
      this.#clock.now().toISOString(),
    );
    this.#store.sessions.setToken(id, this.#hash(token));
    return { token, expiresAt: new Date(expiresAt), ended };
  }

  /** Forget sessions that are over. */
  cleanUp(): void {
    this.#store.sessions.deleteExpired(this.#clock.now().toISOString());
  }
}
