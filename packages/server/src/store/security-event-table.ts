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

  /** The newest of each kind of event in an account's security, newest first. */
  of(userId: string, newest: number): SecurityEventRecord[] {
    return this.#db
      .prepare(
        `SELECT * FROM (
           SELECT *, row_number() OVER (
             PARTITION BY event ORDER BY seq DESC
           ) AS place FROM security_events WHERE user_id = ?
         ) WHERE place <= ? ORDER BY seq DESC`,
      )
      .all(userId, newest)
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

  /** Keep the newest of each kind of event for each account, and remove the rest. */
  deleteAllBut(newest: number): void {
    this.#db
      .prepare(
        `DELETE FROM security_events WHERE seq IN (
           SELECT seq FROM (
             SELECT seq, row_number() OVER (
               PARTITION BY user_id, event ORDER BY seq DESC
             ) AS place FROM security_events
           ) WHERE place > ?
         )`,
      )
      .run(newest);
  }
}
