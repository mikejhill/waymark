/** @file The private addresses of calendar feeds. */

import type { DatabaseSync } from "node:sqlite";

import { Rows } from "./rows.ts";

/** The private addresses of calendar feeds. */
export class FeedTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** Whether a user has a feed link. */
  has(userId: string): boolean {
    return (
      this.#db.prepare("SELECT 1 FROM feeds WHERE user_id = ?").get(userId) !==
      undefined
    );
  }

  /** Store a user's feed link by the hash of its secret, replacing any earlier one. */
  put(userId: string, tokenHash: string, at: string): void {
    this.#db
      .prepare(
        `INSERT INTO feeds (user_id, token_hash, created_at) VALUES (?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET
           token_hash = excluded.token_hash, created_at = excluded.created_at`,
      )
      .run(userId, tokenHash, at);
  }

  /** Remove a user's feed link. */
  delete(userId: string): void {
    this.#db.prepare("DELETE FROM feeds WHERE user_id = ?").run(userId);
  }

  /** The user a feed link belongs to, or null. */
  findUser(tokenHash: string): string | null {
    const row = this.#db
      .prepare("SELECT user_id FROM feeds WHERE token_hash = ?")
      .get(tokenHash);
    return row === undefined ? null : Rows.text(row, "user_id");
  }
}
