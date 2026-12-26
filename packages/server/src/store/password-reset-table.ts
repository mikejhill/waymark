/** @file The links that set a new password, and the addresses they go to. */

import type { DatabaseSync } from "node:sqlite";

import type { PasswordResetRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** The links that set a new password, and the addresses they go to. */
export class PasswordResetTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** Store a link that sets a new password, by the hash of its secret. */
  insert(tokenHash: string, reset: PasswordResetRecord): void {
    this.#db
      .prepare(
        `INSERT INTO password_resets (token_hash, user_id, by_email, ends_two_step, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        tokenHash,
        reset.userId,
        reset.byEmail ? 1 : 0,
        reset.endsTwoStep ? 1 : 0,
        reset.createdAt,
        reset.expiresAt,
      );
  }

  /** Find a link that sets a new password by the hash of its secret, also one that is over. */
  find(tokenHash: string): PasswordResetRecord | null {
    const row = this.#db
      .prepare("SELECT * FROM password_resets WHERE token_hash = ?")
      .get(tokenHash);
    return row === undefined ? null : Rows.reset(row);
  }

  /** The links made for a user, newest first. */
  of(userId: string): PasswordResetRecord[] {
    return this.#db
      .prepare(
        "SELECT * FROM password_resets WHERE user_id = ? ORDER BY created_at DESC",
      )
      .all(userId)
      .map((row) => Rows.reset(row));
  }

  /**
   * End the links made for a user, which still count towards how many were emailed.
   * @param userId - Whose links.
   * @param now - The time.
   * @param emailedBut - Leave this one, and those that were not emailed.
   */
  end(userId: string, now: string, emailedBut?: string): void {
    this.#db
      .prepare(
        `UPDATE password_resets SET expires_at = MIN(expires_at, ?)
         WHERE user_id = ? AND by_email >= ? AND token_hash <> ?`,
      )
      .run(now, userId, emailedBut === undefined ? 0 : 1, emailedBut ?? "");
  }

  /** Forget one link. */
  delete(tokenHash: string): void {
    this.#db
      .prepare("DELETE FROM password_resets WHERE token_hash = ?")
      .run(tokenHash);
  }

  /** Remove links that ended before a time. */
  deleteOld(before: string): void {
    this.#db
      .prepare("DELETE FROM password_resets WHERE expires_at < ?")
      .run(before);
  }

  /** Where a user gets links that set a new password, or null. */
  address(userId: string): string | null {
    const row = this.#db
      .prepare("SELECT address FROM recovery_addresses WHERE user_id = ?")
      .get(userId);
    return row === undefined ? null : Rows.text(row, "address");
  }

  /** Change or remove where a user gets links that set a new password. */
  setAddress(userId: string, address: string | null): void {
    if (address === null) {
      this.#db
        .prepare("DELETE FROM recovery_addresses WHERE user_id = ?")
        .run(userId);
    } else {
      this.#db
        .prepare(
          "INSERT OR REPLACE INTO recovery_addresses (user_id, address) VALUES (?, ?)",
        )
        .run(userId, address);
    }
  }
}
