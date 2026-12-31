/** @file The invites that wait for someone. */

import type { DatabaseSync } from "node:sqlite";

import type { InviteRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** The invites that wait for someone. */
export class InviteTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** Store an invite by the hash of its secret, for the account it opens or for a new one. */
  insert(tokenHash: string, expiresAt: string, userId: string | null): void {
    this.#db
      .prepare(
        "INSERT INTO invites (token_hash, expires_at, user_id) VALUES (?, ?, ?)",
      )
      .run(tokenHash, expiresAt, userId);
  }

  /** An invite that can still be used at `now`, or null. */
  find(tokenHash: string, now: string): InviteRecord | null {
    const row = this.#db
      .prepare(
        "SELECT user_id FROM invites WHERE token_hash = ? AND expires_at > ?",
      )
      .get(tokenHash, now);
    return row === undefined
      ? null
      : { userId: Rows.nullableText(row, "user_id") };
  }

  /** Remove the invites to one person's account. */
  deleteFor(userId: string): void {
    this.#db.prepare("DELETE FROM invites WHERE user_id = ?").run(userId);
  }

  /** Remove a used invite. */
  delete(tokenHash: string): void {
    this.#db.prepare("DELETE FROM invites WHERE token_hash = ?").run(tokenHash);
  }

  /** Remove invites that expired before `now`. */
  deleteExpired(now: string): void {
    this.#db.prepare("DELETE FROM invites WHERE expires_at <= ?").run(now);
  }
}
