/** @file The language model provider of each account that has one. */

import type { DatabaseSync } from "node:sqlite";

import type { AssistRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** The language model provider of each account that has one. */
export class AssistTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** An account's provider, or null. */
  get(userId: string): AssistRecord | null {
    const row = this.#db
      .prepare("SELECT * FROM assists WHERE user_id = ?")
      .get(userId);
    return row === undefined
      ? null
      : {
          sealedKey: Rows.text(row, "sealed_key"),
          keyEnd: Rows.text(row, "key_end"),
          choices: Rows.text(row, "choices"),
        };
  }

  /** Keep an account's provider, in the place of any earlier one. */
  put(userId: string, { sealedKey, keyEnd, choices }: AssistRecord): void {
    this.#db
      .prepare(
        `INSERT INTO assists (user_id, sealed_key, key_end, choices)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET sealed_key = excluded.sealed_key,
           key_end = excluded.key_end, choices = excluded.choices`,
      )
      .run(userId, sealedKey, keyEnd, choices);
  }

  /** Forget an account's provider. */
  delete(userId: string): void {
    this.#db.prepare("DELETE FROM assists WHERE user_id = ?").run(userId);
  }
}
