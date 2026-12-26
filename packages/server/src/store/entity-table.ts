/** @file The tasks, projects, and everything else in a workspace. */

import type { DatabaseSync, SQLOutputValue } from "node:sqlite";

import type { EntityRow } from "./records.ts";
import { Rows } from "./rows.ts";

/** The tasks, projects, and everything else in a workspace. */
export class EntityTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** Every live (not purged) entity row of a user. */
  live(userId: string): EntityRow[] {
    return this.#db
      .prepare(
        "SELECT kind, id, rev, data FROM entities WHERE user_id = ? AND data IS NOT NULL",
      )
      .all(userId)
      .map((row) => EntityTable.#entityRow(row));
  }

  /** Whether an id of a shared kind already means something else, for anyone on the server. */
  idTaken(userId: string, kind: string, id: string): boolean {
    const row = this.#db
      .prepare(
        `SELECT 1 FROM entities
         WHERE id = :id AND data IS NOT NULL AND NOT (user_id = :userId AND kind = :kind)
           AND kind NOT IN ('member', 'display', 'setting', 'notification')
         LIMIT 1`,
      )
      .get({ id, userId, kind });
    return row !== undefined;
  }

  /** Entity rows (including tombstones) changed after `rev`, oldest first. */
  since(userId: string, rev: number): EntityRow[] {
    return this.#db
      .prepare(
        "SELECT kind, id, rev, data FROM entities WHERE user_id = ? AND rev > ? ORDER BY rev",
      )
      .all(userId, rev)
      .map((row) => EntityTable.#entityRow(row));
  }

  /** Insert or replace an entity row; `at` is when it was removed, if it was. */
  put(userId: string, row: EntityRow, at: string): void {
    this.#db
      .prepare(
        `INSERT INTO entities (user_id, kind, id, rev, data, removed_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, kind, id) DO UPDATE
         SET rev = excluded.rev, data = excluded.data, removed_at = excluded.removed_at`,
      )
      .run(
        userId,
        row.kind,
        row.id,
        row.rev,
        row.data,
        row.data === null ? at : null,
      );
  }

  /** Map a result row to an entity row. */
  static #entityRow(row: Record<string, SQLOutputValue>): EntityRow {
    return {
      kind: Rows.text(row, "kind"),
      id: Rows.text(row, "id"),
      rev: Rows.integer(row, "rev"),
      data: Rows.nullableText(row, "data"),
    };
  }
}
