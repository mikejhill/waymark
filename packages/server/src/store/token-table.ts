/** @file The tokens other programs use. */

import type { DatabaseSync } from "node:sqlite";

import type { TokenRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** The tokens other programs use. */
export class TokenTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** A user's API tokens, oldest first. */
  of(userId: string): TokenRecord[] {
    return this.#db
      .prepare(
        "SELECT * FROM tokens WHERE user_id = ? ORDER BY created_at, rowid",
      )
      .all(userId)
      .map((row) => Rows.token(row));
  }

  /** Store an API token by the hash of its secret. */
  insert(userId: string, tokenHash: string, token: TokenRecord): void {
    this.#db
      .prepare(
        `INSERT INTO tokens (id, user_id, token_hash, name, scopes, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        token.id,
        userId,
        tokenHash,
        token.name,
        token.scopes.join(" "),
        token.createdAt,
        token.expiresAt,
      );
  }

  /** Put another secret, and its dates, in the place of a token's earlier ones. */
  renew(userId: string, tokenHash: string, token: TokenRecord): void {
    this.#db
      .prepare(
        `UPDATE tokens SET token_hash = ?, created_at = ?, last_used_at = ?, expires_at = ?
         WHERE user_id = ? AND id = ?`,
      )
      .run(
        tokenHash,
        token.createdAt,
        token.lastUsedAt,
        token.expiresAt,
        userId,
        token.id,
      );
  }

  /** The API token behind a secret's hash and whose it is, or null. */
  find(tokenHash: string): { userId: string; token: TokenRecord } | null {
    const row = this.#db
      .prepare("SELECT * FROM tokens WHERE token_hash = ?")
      .get(tokenHash);
    return row === undefined
      ? null
      : { userId: Rows.text(row, "user_id"), token: Rows.token(row) };
  }

  /** Record when an API token was used. */
  setUsed(id: string, at: string): void {
    this.#db
      .prepare("UPDATE tokens SET last_used_at = ? WHERE id = ?")
      .run(at, id);
  }

  /** Remove one of a user's API tokens. */
  delete(userId: string, id: string): void {
    this.#db
      .prepare("DELETE FROM tokens WHERE user_id = ? AND id = ?")
      .run(userId, id);
  }
}
