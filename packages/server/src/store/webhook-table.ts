/** @file Webhooks, and the messages that wait to be sent. */

import type { DatabaseSync } from "node:sqlite";

import type { DeliveryRecord, WebhookRecord } from "./records.ts";
import { Rows } from "./rows.ts";

/** Webhooks, and the messages that wait to be sent. */
export class WebhookTable {
  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** Everyone's webhooks, oldest first. */
  all(): WebhookRecord[] {
    return this.#db
      .prepare("SELECT * FROM webhooks ORDER BY created_at, rowid")
      .all()
      .map((row) => Rows.webhook(row));
  }

  /** Store a new webhook. */
  insert(
    webhook: Pick<
      WebhookRecord,
      "id" | "userId" | "url" | "secret" | "topics" | "createdAt"
    >,
  ): void {
    this.#db
      .prepare(
        `INSERT INTO webhooks (id, user_id, url, secret, topics, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        webhook.id,
        webhook.userId,
        webhook.url,
        webhook.secret,
        webhook.topics.join(" "),
        webhook.createdAt,
      );
  }

  /** Record how a webhook is doing. */
  setHealth(
    id: string,
    health: Pick<
      WebhookRecord,
      "active" | "failures" | "nextAt" | "lastSentAt" | "lastError"
    >,
  ): void {
    this.#db
      .prepare(
        `UPDATE webhooks SET active = ?, failures = ?, next_at = ?,
           last_sent_at = ?, last_error = ? WHERE id = ?`,
      )
      .run(
        health.active ? 1 : 0,
        health.failures,
        health.nextAt,
        health.lastSentAt,
        health.lastError,
        id,
      );
  }

  /** Remove a webhook and what was waiting for it. */
  delete(id: string): void {
    this.#db.prepare("DELETE FROM webhooks WHERE id = ?").run(id);
  }

  /** Put a message at the end of a webhook's line. */
  queue(webhookId: string, { id, body }: DeliveryRecord): void {
    this.#db
      .prepare("INSERT INTO deliveries (id, webhook_id, body) VALUES (?, ?, ?)")
      .run(id, webhookId, body);
  }

  /** The message at the front of a webhook's line, or null. */
  next(webhookId: string): DeliveryRecord | null {
    const row = this.#db
      .prepare(
        "SELECT id, body FROM deliveries WHERE webhook_id = ? ORDER BY seq LIMIT 1",
      )
      .get(webhookId);
    return row === undefined
      ? null
      : { id: Rows.text(row, "id"), body: Rows.text(row, "body") };
  }

  /** How many messages wait for a webhook. */
  countWaiting(webhookId: string): number {
    const row = this.#db
      .prepare("SELECT COUNT(*) AS count FROM deliveries WHERE webhook_id = ?")
      .get(webhookId);
    return row === undefined ? 0 : Rows.integer(row, "count");
  }

  /** Take a delivered message out of the line. */
  deleteDelivery(id: string): void {
    this.#db.prepare("DELETE FROM deliveries WHERE id = ?").run(id);
  }

  /** Empty a webhook's line. */
  clear(webhookId: string): void {
    this.#db
      .prepare("DELETE FROM deliveries WHERE webhook_id = ?")
      .run(webhookId);
  }
}
