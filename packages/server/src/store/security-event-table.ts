/** @file What happened to the security of accounts. */

import type { DatabaseSync } from "node:sqlite";

import type { SecurityEventRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** What happened to the security of accounts. */
export class SecurityEventTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** Record something that happened to an account's security. */
  insert(userId: string, event: SecurityEventRecord): void {
    this.#db
      .prepare(
        "INSERT INTO security_events (user_id, at, event, address, device) VALUES (?, ?, ?, ?, ?)",
      )
      .run(userId, event.at, event.event, event.address, event.device);
  }

  /** What happened to an account's security, newest first. */
  of(userId: string, limit: number): SecurityEventRecord[] {
    return this.#db
      .prepare(
        "SELECT * FROM security_events WHERE user_id = ? ORDER BY seq DESC LIMIT ?",
      )
      .all(userId, limit)
      .map((row) => ({
        at: Rows.text(row, "at"),
        event: Rows.text(row, "event"),
        address: Rows.text(row, "address"),
        device: Rows.text(row, "device"),
      }));
  }

  /** When something last happened to an account's security, from anywhere or one place, or null. */
  last(
    userId: string,
    event: string,
    place: Pick<SecurityEventRecord, "address" | "device"> | null,
  ): string | null {
    const row = this.#db
      .prepare(
        `SELECT at FROM security_events
         WHERE user_id = ?1 AND event = ?2 AND address = ifnull(?3, address)
           AND device = ifnull(?4, device)
         ORDER BY seq DESC LIMIT 1`,
      )
      .get(userId, event, place?.address ?? null, place?.device ?? null);
    return row === undefined ? null : Rows.text(row, "at");
  }

  /** Remove what happened before a time. */
  deleteBefore(before: string): void {
    this.#db.prepare("DELETE FROM security_events WHERE at < ?").run(before);
  }
}
