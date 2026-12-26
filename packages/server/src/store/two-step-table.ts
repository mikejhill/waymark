/** @file The second step of signing in, and its recovery codes. */

import type { DatabaseSync } from "node:sqlite";

import type { TwoStepRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** The second step of signing in, and its recovery codes. */
export class TwoStepTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** A user's authenticator app, or null. */
  find(userId: string): TwoStepRecord | null {
    const row = this.#db
      .prepare(
        "SELECT secret, enabled, last_step FROM two_step WHERE user_id = ?",
      )
      .get(userId);
    return row === undefined
      ? null
      : {
          secret: Rows.text(row, "secret"),
          enabled: Rows.integer(row, "enabled") === 1,
          lastStep: Rows.integer(row, "last_step"),
        };
  }

  /** Remember an authenticator app that has not shown yet that it works. */
  put(userId: string, secret: string): void {
    this.#db
      .prepare(
        "INSERT OR REPLACE INTO two_step (user_id, secret) VALUES (?, ?)",
      )
      .run(userId, secret);
  }

  /**
   * Ask for codes from now on, and take none up to this time step any more.
   * @returns False when one of this step or later was used already.
   */
  useCode(userId: string, step: number): boolean {
    return (
      this.#db
        .prepare(
          "UPDATE two_step SET enabled = 1, last_step = ? WHERE user_id = ? AND last_step < ?",
        )
        .run(step, userId, step).changes === 1
    );
  }

  /** Forget a user's authenticator app and recovery codes. */
  delete(userId: string): void {
    this.#db.prepare("DELETE FROM two_step WHERE user_id = ?").run(userId);
    this.replaceRecoveryCodes(userId, []);
  }

  /** Replace a user's recovery codes, given as hashes. */
  replaceRecoveryCodes(userId: string, hashes: readonly string[]): void {
    this.#db
      .prepare("DELETE FROM recovery_codes WHERE user_id = ?")
      .run(userId);
    const insert = this.#db.prepare(
      "INSERT INTO recovery_codes (user_id, hash) VALUES (?, ?)",
    );
    for (const hash of hashes) {
      insert.run(userId, hash);
    }
  }

  /** How many recovery codes a user has left. */
  countRecoveryCodes(userId: string): number {
    const row = this.#db
      .prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ?")
      .get(userId);
    return row === undefined ? 0 : Rows.integer(row, "n");
  }

  /** Whether a recovery code can be used. */
  hasRecoveryCode(userId: string, hash: string): boolean {
    return (
      this.#db
        .prepare("SELECT 1 FROM recovery_codes WHERE user_id = ? AND hash = ?")
        .get(userId, hash) !== undefined
    );
  }

  /** Use a recovery code up; returns whether it was there. */
  deleteRecoveryCode(userId: string, hash: string): boolean {
    return (
      this.#db
        .prepare("DELETE FROM recovery_codes WHERE user_id = ? AND hash = ?")
        .run(userId, hash).changes === 1
    );
  }
}
