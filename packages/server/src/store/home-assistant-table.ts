/** @file Which account belongs to which Home Assistant user. */

import type { DatabaseSync } from "node:sqlite";

import { Rows } from "./rows.ts";

/** Which account belongs to which Home Assistant user. */
export class HomeAssistantTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** The account of a Home Assistant user, or null when they have none yet. */
  accountOf(homeAssistantId: string): string | null {
    const row = this.#db
      .prepare(
        "SELECT user_id FROM home_assistant_users WHERE home_assistant_id = ?",
      )
      .get(homeAssistantId);
    return row === undefined ? null : Rows.text(row, "user_id");
  }

  /** Whether an account is tied to a Home Assistant user. */
  isTied(userId: string): boolean {
    return (
      this.#db
        .prepare("SELECT 1 FROM home_assistant_users WHERE user_id = ?")
        .get(userId) !== undefined
    );
  }

  /** Untie an account from its Home Assistant user. */
  untie(userId: string): void {
    this.#db
      .prepare("DELETE FROM home_assistant_users WHERE user_id = ?")
      .run(userId);
  }

  /** Tie an account to a Home Assistant user. */
  insert(homeAssistantId: string, userId: string): void {
    this.#db
      .prepare(
        "INSERT INTO home_assistant_users (home_assistant_id, user_id) VALUES (?, ?)",
      )
      .run(homeAssistantId, userId);
  }
}
