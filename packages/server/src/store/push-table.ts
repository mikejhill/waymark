/** @file The devices that get push notifications. */

import type { DatabaseSync } from "node:sqlite";

import type { PushRecord, SubscriptionRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** The devices that get push notifications. */
export class PushTable {
  /** The session of a device that was told that its session is over. */
  static readonly #told = "told";

  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /**
   * The devices of a user that get push notifications, and whether their session goes on at
   * `now`. One without a session counts as signed in while its user is anywhere. Leaves out
   * those that were told that theirs is over.
   */
  of(userId: string, now: string): SubscriptionRecord[] {
    return this.#db
      .prepare(
        `SELECT endpoint, p256dh, auth, session_id, EXISTS (
           SELECT 1 FROM sessions
           WHERE sessions.user_id = subscribed.user_id AND expires_at >= ?
             AND (id = session_id OR session_id IS NULL)
         ) AS signed_in
         FROM push_subscriptions AS subscribed
         WHERE user_id = ? AND session_id IS NOT '${PushTable.#told}'`,
      )
      .all(now, userId)
      .map((row) => ({
        sessionId: Rows.nullableText(row, "session_id"),
        signedIn: Rows.integer(row, "signed_in") === 1,
        endpoint: Rows.text(row, "endpoint"),
        p256dh: Rows.text(row, "p256dh"),
        auth: Rows.text(row, "auth"),
      }));
  }

  /** Whose device this is, or null when it is not known. */
  userOf(endpoint: string): string | null {
    const row = this.#db
      .prepare("SELECT user_id FROM push_subscriptions WHERE endpoint = ?")
      .get(endpoint);
    return row === undefined ? null : Rows.text(row, "user_id");
  }

  /** Record a device and its session; a device belongs to whoever subscribed on it last. */
  put(userId: string, sessionId: string, device: PushRecord, at: string): void {
    this.#db
      .prepare(
        `INSERT INTO push_subscriptions (endpoint, user_id, session_id, p256dh, auth, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (endpoint) DO UPDATE SET
           user_id = excluded.user_id, session_id = excluded.session_id,
           p256dh = excluded.p256dh, auth = excluded.auth`,
      )
      .run(device.endpoint, userId, sessionId, device.p256dh, device.auth, at);
  }

  /** Forget a user's device. */
  delete(userId: string, endpoint: string): void {
    this.#db
      .prepare(
        "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?",
      )
      .run(userId, endpoint);
  }

  /** Send nothing more to a device, but remember whose it is, so that signing in there renews it. */
  silence({ endpoint, sessionId }: SubscriptionRecord): void {
    this.#db
      .prepare(
        "UPDATE push_subscriptions SET session_id = ? WHERE endpoint = ? AND session_id IS ?",
      )
      .run(PushTable.#told, endpoint, sessionId);
  }

  /** Forget a device, unless it was subscribed again with another session since it was read. */
  deleteStale({ endpoint, sessionId }: SubscriptionRecord): void {
    this.#db
      .prepare(
        "DELETE FROM push_subscriptions WHERE endpoint = ? AND session_id IS ?",
      )
      .run(endpoint, sessionId);
  }
}
