/** @file Reads the columns and records of result rows. */

import type { SQLOutputValue } from "node:sqlite";

import type {
  PasswordResetRecord,
  SessionRecord,
  TokenRecord,
  UserRecord,
  WebhookRecord,
} from "./records.ts";

/** Reads rows of the database. */
export class Rows {
  /** Read a string column. */
  static text(row: Record<string, SQLOutputValue>, column: string): string {
    const value = row[column];
    return typeof value === "string" ? value : String(value);
  }

  /** Read an integer column. */
  static integer(row: Record<string, SQLOutputValue>, column: string): number {
    return Number(row[column]);
  }

  /** Read a nullable string column. */
  static nullableText(
    row: Record<string, SQLOutputValue>,
    column: string,
  ): string | null {
    const value = row[column];
    return value === null || value === undefined ? null : String(value);
  }

  /** Read a user. */
  static user(row: Record<string, SQLOutputValue>): UserRecord {
    return {
      id: Rows.text(row, "id"),
      name: Rows.text(row, "name"),
      passwordHash: Rows.text(row, "password_hash"),
      createdAt: Rows.text(row, "created_at"),
      rev: Rows.integer(row, "rev"),
      owner: Rows.integer(row, "owner") === 1,
      waiting: Rows.integer(row, "waiting") === 1,
    };
  }

  /** Read a session. */
  static session(row: Record<string, SQLOutputValue>): SessionRecord {
    return {
      id: Rows.text(row, "id"),
      tokenHash: Rows.text(row, "token_hash"),
      userId: Rows.text(row, "user_id"),
      createdAt: Rows.text(row, "created_at"),
      expiresAt: Rows.text(row, "expires_at"),
      lastSeenAt: Rows.text(row, "last_seen_at"),
      confirmedAt: Rows.text(row, "confirmed_at"),
      firstAddress: Rows.text(row, "first_address"),
      address: Rows.text(row, "address"),
      device: Rows.text(row, "device"),
    };
  }

  /** Read an API token. */
  static token(row: Record<string, SQLOutputValue>): TokenRecord {
    return {
      id: Rows.text(row, "id"),
      name: Rows.text(row, "name"),
      scopes: Rows.text(row, "scopes").split(" "),
      createdAt: Rows.text(row, "created_at"),
      lastUsedAt: Rows.nullableText(row, "last_used_at"),
      expiresAt: Rows.nullableText(row, "expires_at"),
    };
  }

  /** Read a link that sets a new password. */
  static reset(row: Record<string, SQLOutputValue>): PasswordResetRecord {
    return {
      userId: Rows.text(row, "user_id"),
      byEmail: Rows.integer(row, "by_email") === 1,
      endsTwoStep: Rows.integer(row, "ends_two_step") === 1,
      createdAt: Rows.text(row, "created_at"),
      expiresAt: Rows.text(row, "expires_at"),
    };
  }

  /** Read a webhook. */
  static webhook(row: Record<string, SQLOutputValue>): WebhookRecord {
    return {
      id: Rows.text(row, "id"),
      userId: Rows.text(row, "user_id"),
      url: Rows.text(row, "url"),
      secret: Rows.text(row, "secret"),
      topics: Rows.text(row, "topics").split(" "),
      createdAt: Rows.text(row, "created_at"),
      active: Rows.integer(row, "active") === 1,
      failures: Rows.integer(row, "failures"),
      nextAt: Rows.nullableText(row, "next_at"),
      lastSentAt: Rows.nullableText(row, "last_sent_at"),
      lastError: Rows.nullableText(row, "last_error"),
    };
  }
}
