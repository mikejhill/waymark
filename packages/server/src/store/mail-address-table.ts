/** @file The addresses that turn email into tasks. */

import type { DatabaseSync } from "node:sqlite";

import type { MailAddressRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** The addresses that turn email into tasks. */
export class MailAddressTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** Every address that turns email into tasks, oldest first. */
  all(): MailAddressRecord[] {
    return this.#db
      .prepare("SELECT * FROM mail_addresses ORDER BY rowid")
      .all()
      .map((row) => ({
        secret: Rows.text(row, "secret"),
        userId: Rows.text(row, "user_id"),
        projectId: Rows.nullableText(row, "project_id"),
      }));
  }

  /** Store an address. */
  insert({ secret, userId, projectId }: MailAddressRecord): void {
    this.#db
      .prepare(
        "INSERT INTO mail_addresses (secret, user_id, project_id) VALUES (?, ?, ?)",
      )
      .run(secret, userId, projectId);
  }

  /** Remove an address. */
  delete(secret: string): void {
    this.#db.prepare("DELETE FROM mail_addresses WHERE secret = ?").run(secret);
  }
}
