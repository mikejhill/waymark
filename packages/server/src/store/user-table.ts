/** @file The people with an account. */

import type { DatabaseSync } from "node:sqlite";

import type { UserRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** The people with an account. */
export class UserTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** How many users exist. */
  count(): number {
    const row = this.#db.prepare("SELECT COUNT(*) AS n FROM users").get();
    return row === undefined ? 0 : Rows.integer(row, "n");
  }

  /** Every user id. */
  ids(): string[] {
    return this.#db
      .prepare("SELECT id FROM users")
      .all()
      .map((row) => Rows.text(row, "id"));
  }

  /** Every user, in the order they joined. */
  all(): UserRecord[] {
    return this.#db
      .prepare("SELECT * FROM users ORDER BY created_at, rowid")
      .all()
      .map((row) => Rows.user(row));
  }

  /** Insert a user. */
  insert(user: UserRecord): void {
    this.#db
      .prepare(
        "INSERT INTO users (id, name, password_hash, created_at, rev, owner, waiting) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run(
        user.id,
        user.name,
        user.passwordHash,
        user.createdAt,
        user.rev,
        user.owner ? 1 : 0,
        user.waiting === true ? 1 : 0,
      );
  }

  /** Delete a user with everything stored for them. */
  delete(userId: string): void {
    this.#db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  }

  /** Find a user by id or by name (ignoring case). */
  find(by: { id: string } | { name: string }): UserRecord | null {
    const row =
      "id" in by
        ? this.#db.prepare("SELECT * FROM users WHERE id = ?").get(by.id)
        : this.#db.prepare("SELECT * FROM users WHERE name = ?").get(by.name);
    return row === undefined ? null : Rows.user(row);
  }

  /** Note that someone who was added ahead of time has come in. */
  arrive(userId: string): void {
    this.#db.prepare("UPDATE users SET waiting = 0 WHERE id = ?").run(userId);
  }

  /**
   * Replace a user's password hash unless it changed meanwhile; returns whether it did not.
   * Whoever has a password is no longer waited for.
   */
  replacePassword(userId: string, from: string, to: string): boolean {
    const { changes } = this.#db
      .prepare(
        "UPDATE users SET password_hash = ?, waiting = 0 WHERE id = ? AND password_hash = ?",
      )
      .run(to, userId, from);
    return Number(changes) > 0;
  }

  /** Set a user's current revision. */
  setRev(userId: string, rev: number): void {
    this.#db.prepare("UPDATE users SET rev = ? WHERE id = ?").run(rev, userId);
  }

  /** When a user's reminders were last checked, or null before the first check. */
  remindersCheckedAt(userId: string): string | null {
    const row = this.#db
      .prepare("SELECT reminders_checked_at FROM users WHERE id = ?")
      .get(userId);
    return row === undefined
      ? null
      : Rows.nullableText(row, "reminders_checked_at");
  }

  /** Record when a user's reminders were checked. */
  setRemindersCheckedAt(userId: string, at: string): void {
    this.#db
      .prepare("UPDATE users SET reminders_checked_at = ? WHERE id = ?")
      .run(at, userId);
  }

  /** The revision up to which a user's removals are forgotten. */
  forgottenRev(userId: string): number {
    const row = this.#db
      .prepare("SELECT forgotten_rev FROM users WHERE id = ?")
      .get(userId);
    return row === undefined ? 0 : Rows.integer(row, "forgotten_rev");
  }
}
