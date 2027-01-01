/** @file The sessions of signed-in browsers. */

import type { DatabaseSync } from "node:sqlite";

import type { SessionRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** The sessions of signed-in browsers. */
export class SessionTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** Store a session by the hash of its token. */
  insert(session: SessionRecord): void {
    this.#db
      .prepare(
        `INSERT INTO sessions (token_hash, id, user_id, created_at, expires_at,
           last_seen_at, confirmed_at, first_address, address, device)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        session.tokenHash,
        session.id,
        session.userId,
        session.createdAt,
        session.expiresAt,
        session.lastSeenAt,
        session.confirmedAt,
        session.firstAddress,
        session.address,
        session.device,
      );
  }

  /** Find a session by the hash of its token. */
  find(tokenHash: string): SessionRecord | null {
    const row = this.#db
      .prepare("SELECT * FROM sessions WHERE token_hash = ?")
      .get(tokenHash);
    return row === undefined ? null : Rows.session(row);
  }

  /** A user's sessions that are not over at `now`, last used first. */
  of(userId: string, now: string): SessionRecord[] {
    return this.#db
      .prepare(
        `SELECT * FROM sessions WHERE user_id = ? AND expires_at >= ?
         ORDER BY last_seen_at DESC, rowid DESC`,
      )
      .all(userId, now)
      .map((row) => Rows.session(row));
  }

  /** Record when and from where a session was used. */
  setSeen(
    id: string,
    at: string,
    { address, device }: Pick<SessionRecord, "address" | "device">,
  ): void {
    this.#db
      .prepare(
        "UPDATE sessions SET last_seen_at = ?, address = ?, device = ? WHERE id = ?",
      )
      .run(at, address, device, id);
  }

  /** Record when the password was given in a session. */
  setConfirmed(id: string, at: string): void {
    this.#db
      .prepare("UPDATE sessions SET confirmed_at = ? WHERE id = ?")
      .run(at, id);
  }

  /** Give a session another token, by its hash. */
  setToken(id: string, tokenHash: string): void {
    this.#db
      .prepare("UPDATE sessions SET token_hash = ? WHERE id = ?")
      .run(tokenHash, id);
  }

  /** Remove one of a user's sessions, and the notifications its device gets. */
  delete(userId: string, id: string): void {
    this.#db
      .prepare(
        "DELETE FROM push_subscriptions WHERE user_id = ? AND session_id = ?",
      )
      .run(userId, id);
    // One from before devices were told apart may be this one's. It is asked to open Waymark
    // instead of getting reminders, which puts it right if it is another's.
    this.#db
      .prepare(
        "UPDATE push_subscriptions SET session_id = '' WHERE user_id = ? AND session_id IS NULL",
      )
      .run(userId);
    this.#db
      .prepare("DELETE FROM sessions WHERE user_id = ? AND id = ?")
      .run(userId, id);
  }

  /**
   * Remove all of a user's sessions but one, and the notifications of every other device.
   * @returns How many that were not over at `now` went.
   */
  deleteOthers(userId: string, keepId: string, now: string): number {
    this.#db
      .prepare(
        "DELETE FROM push_subscriptions WHERE user_id = ? AND session_id IS NOT ?",
      )
      .run(userId, keepId);
    const live = this.of(userId, now).filter(({ id }) => id !== keepId);
    this.#db
      .prepare("DELETE FROM sessions WHERE user_id = ? AND id <> ?")
      .run(userId, keepId);
    return live.length;
  }

  /** Remove sessions that expired before `now`. */
  deleteExpired(now: string): void {
    this.#db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
  }
}
