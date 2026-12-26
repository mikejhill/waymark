/** @file The invites that wait for someone. */

import type { DatabaseSync } from "node:sqlite";

/** The invites that wait for someone. */
export class InviteTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** Store an invite by the hash of its secret. */
  insert(tokenHash: string, expiresAt: string): void {
    this.#db
      .prepare("INSERT INTO invites (token_hash, expires_at) VALUES (?, ?)")
      .run(tokenHash, expiresAt);
  }

  /** Whether an invite can still be used at `now`. */
  has(tokenHash: string, now: string): boolean {
    return (
      this.#db
        .prepare(
          "SELECT 1 FROM invites WHERE token_hash = ? AND expires_at > ?",
        )
        .get(tokenHash, now) !== undefined
    );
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
