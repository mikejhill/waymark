/** @file The commands that were already answered. */

import type { DatabaseSync } from "node:sqlite";

import type { CommandRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** The commands that were already answered. */
export class CommandTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** Find a command a user already sent. */
  find(userId: string, commandId: string): CommandRecord | null {
    const row = this.#db
      .prepare("SELECT rev, error FROM commands WHERE user_id = ? AND id = ?")
      .get(userId, commandId);
    return row === undefined
      ? null
      : {
          rev: Rows.integer(row, "rev"),
          error: Rows.nullableText(row, "error"),
        };
  }

  /** Record a command's outcome, and when it came. */
  insert(
    userId: string,
    commandId: string,
    record: CommandRecord,
    at: string,
  ): void {
    this.#db
      .prepare(
        "INSERT INTO commands (user_id, id, rev, error, at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(userId, commandId, record.rev, record.error, at);
  }
}
