/** @file What each task means, as numbers to compare. */

import type { DatabaseSync } from "node:sqlite";

import type { MeaningRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** What each task means, as numbers to compare. */
export class MeaningTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** The meanings an account's tasks have so far. */
  of(userId: string): MeaningRecord[] {
    return this.#db
      .prepare("SELECT task_id, hash, vector FROM meanings WHERE user_id = ?")
      .all(userId)
      .map((row) => {
        const { vector } = row;
        const bytes = vector instanceof Uint8Array ? vector : new Uint8Array();
        return {
          taskId: Rows.text(row, "task_id"),
          hash: Rows.text(row, "hash"),
          // A copy, as the numbers must begin at a multiple of four bytes.
          vector: new Float32Array(new Uint8Array(bytes).buffer),
        };
      });
  }

  /** Keep the meaning of a task. */
  put(userId: string, { taskId, hash, vector }: MeaningRecord): void {
    this.#db
      .prepare(
        `INSERT INTO meanings (user_id, task_id, hash, vector)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, task_id) DO UPDATE SET hash = excluded.hash,
           vector = excluded.vector`,
      )
      .run(
        userId,
        taskId,
        hash,
        new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength),
      );
  }

  /** Forget the meaning of a task. */
  delete(userId: string, taskId: string): void {
    this.#db
      .prepare("DELETE FROM meanings WHERE user_id = ? AND task_id = ?")
      .run(userId, taskId);
  }

  /** Forget the meanings of all of an account's tasks. */
  clear(userId: string): void {
    this.#db.prepare("DELETE FROM meanings WHERE user_id = ?").run(userId);
  }
}
