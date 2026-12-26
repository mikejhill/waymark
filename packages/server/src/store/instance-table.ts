/** @file Values kept for the whole server. */

import type { DatabaseSync } from "node:sqlite";

import { Rows } from "./rows.ts";

/** Values kept for the whole server. */
export class InstanceTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** A value kept for the whole server, or null. */
  get(key: string): string | null {
    const row = this.#db
      .prepare("SELECT value FROM instance WHERE key = ?")
      .get(key);
    return row === undefined ? null : Rows.text(row, "value");
  }

  /** Keep a value for the whole server. */
  set(key: string, value: string): void {
    this.#db
      .prepare(
        `INSERT INTO instance (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value);
  }
}
