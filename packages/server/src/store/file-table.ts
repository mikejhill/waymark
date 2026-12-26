/** @file The files attached to comments. */

import type { DatabaseSync, SQLOutputValue } from "node:sqlite";

import type { FileRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** The files attached to comments. */
export class FileTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** The ids of a user's files. */
  ids(userId: string): string[] {
    return this.#db
      .prepare("SELECT id FROM files WHERE user_id = ?")
      .all(userId)
      .map((row) => Rows.text(row, "id"));
  }

  /** Record a stored file. */
  insert(file: FileRecord): void {
    this.#db
      .prepare(
        "INSERT INTO files (id, user_id, name, type, size, created_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        file.id,
        file.userId,
        file.name,
        file.type,
        file.size,
        file.createdAt,
      );
  }

  /** Find a file by id. */
  find(id: string): FileRecord | null {
    const row = this.#db.prepare("SELECT * FROM files WHERE id = ?").get(id);
    return row === undefined ? null : FileTable.#fileRecord(row);
  }

  /** Files created before `before`, across all users. */
  before(before: string): FileRecord[] {
    return this.#db
      .prepare("SELECT * FROM files WHERE created_at < ?")
      .all(before)
      .map((row) => FileTable.#fileRecord(row));
  }

  /** Hand a file to another user. */
  setUser(id: string, userId: string): void {
    this.#db
      .prepare("UPDATE files SET user_id = ? WHERE id = ?")
      .run(userId, id);
  }

  /** Forget a stored file. */
  delete(id: string): void {
    this.#db.prepare("DELETE FROM files WHERE id = ?").run(id);
  }

  /** Map a result row to a file record. */
  static #fileRecord(row: Record<string, SQLOutputValue>): FileRecord {
    return {
      id: Rows.text(row, "id"),
      userId: Rows.text(row, "user_id"),
      name: Rows.text(row, "name"),
      type: Rows.text(row, "type"),
      size: Rows.integer(row, "size"),
      createdAt: Rows.text(row, "created_at"),
    };
  }
}
