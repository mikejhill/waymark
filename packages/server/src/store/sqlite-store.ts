/** @file SQLite storage for users, sessions, entities, and the command log. */

import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";

import type { DayTally } from "@waymark/core";

/** A stored user. */
export interface UserRecord {
  readonly id: string;
  readonly name: string;
  readonly passwordHash: string;
  readonly createdAt: string;
  readonly rev: number;
  /** True for the account that set the server up. */
  readonly owner: boolean;
}

/** A stored session: one device that is signed in. The token is stored only as a hash. */
export interface SessionRecord {
  readonly id: string;
  /** The hash of the token in the cookie, which a change of the password replaces. */
  readonly tokenHash: string;
  readonly userId: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly lastSeenAt: string;
  /** When the password was last given in it; empty when that was before this was kept. */
  readonly confirmedAt: string;
  /** Where it was last used from; empty until it is used after an update from before 1.7. */
  readonly address: string;
  /** The browser and system, in words. */
  readonly device: string;
}

/** Something that happened to an account's security; the auth feature has the names. */
export interface SecurityEventRecord {
  readonly at: string;
  readonly event: string;
  readonly address: string;
  readonly device: string;
}

/** A stored API token, without its secret. */
export interface TokenRecord {
  readonly id: string;
  readonly name: string;
  readonly access: "read" | "write";
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
  /** When it stops working, or null when it goes on. */
  readonly expiresAt: string | null;
}

/** A link that sets a new password. */
export interface PasswordResetRecord {
  readonly userId: string;
  /** Whether the person asked for it, rather than the server's owner. */
  readonly byEmail: boolean;
  /** Whether using it also turns two-step sign-in off. */
  readonly endsTwoStep: boolean;
  readonly createdAt: string;
  readonly expiresAt: string;
}

/** A stored webhook. */
export interface WebhookRecord {
  readonly id: string;
  readonly userId: string;
  readonly url: string;
  /** Signs each message, so unlike other secrets it is kept as it is. */
  readonly secret: string;
  readonly topics: readonly string[];
  readonly createdAt: string;
  /** False once too many messages in a row could not be delivered. */
  readonly active: boolean;
  /** Failed tries since the last message that arrived. */
  readonly failures: number;
  /** No tries before this time, or null to try at once. */
  readonly nextAt: string | null;
  readonly lastSentAt: string | null;
  readonly lastError: string | null;
}

/** A message waiting to go to a webhook. */
export interface DeliveryRecord {
  readonly id: string;
  readonly body: string;
}

/** A stored address that turns email into tasks. */
export interface MailAddressRecord {
  /** The part of the address nobody can guess. */
  readonly secret: string;
  readonly userId: string;
  /** Where tasks go, or null for the Inbox. */
  readonly projectId: string | null;
}

/** A stored entity row; `data` is null for a purged entity's tombstone. */
export interface EntityRow {
  readonly kind: string;
  readonly id: string;
  readonly rev: number;
  readonly data: string | null;
}

/** A stored file's details; its bytes live beside the database. */
export interface FileRecord {
  readonly id: string;
  readonly userId: string;
  readonly name: string;
  readonly type: string;
  readonly size: number;
  readonly createdAt: string;
}

/** A stored device that gets push notifications. */
export interface PushRecord {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

/** A user's authenticator app. */
export interface TwoStepRecord {
  readonly secret: string;
  /** False until a code showed that the app works. */
  readonly enabled: boolean;
  /** The time step of the last code that was used, so that none works twice. */
  readonly lastStep: number;
}

/** The session of a device that was told that its session is over. */
const TOLD = "told";

/** A device that push notifications can go to. */
export interface SubscriptionRecord extends PushRecord {
  /** Null when it was subscribed before sessions were remembered with it. */
  readonly sessionId: string | null;
  /** Whether the session it belongs to goes on. */
  readonly signedIn: boolean;
}

/** A stored history entry; its event and kind are text the history service wrote. */
export interface ActivityRow {
  readonly seq: number;
  readonly at: string;
  readonly actorId: string;
  readonly actor: string;
  readonly event: string;
  readonly kind: string;
  readonly entityId: string;
  readonly projectId: string;
  readonly taskId: string | null;
  readonly title: string;
  readonly detail: string;
}

/** Which history entries to read; null leaves a condition out. */
export interface ActivityQuery {
  /** The projects and teams the reader has. */
  readonly projectIds: readonly string[];
  readonly taskId: string | null;
  readonly actorId: string | null;
  readonly event: string | null;
  /** Only entries older than this one. */
  readonly before: number | null;
  readonly limit: number;
}

/** A previously applied command's outcome, for idempotent retries. */
export interface CommandRecord {
  readonly rev: number;
  readonly error: string | null;
}

/** Where the epoch is kept. */
const EPOCH = "sync.epoch";

const MIGRATIONS: readonly string[] = [
  `CREATE TABLE users (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL UNIQUE COLLATE NOCASE,
     password_hash TEXT NOT NULL,
     created_at TEXT NOT NULL,
     rev INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     created_at TEXT NOT NULL,
     expires_at TEXT NOT NULL
   );
   CREATE TABLE entities (
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     kind TEXT NOT NULL,
     id TEXT NOT NULL,
     rev INTEGER NOT NULL,
     data TEXT,
     PRIMARY KEY (user_id, kind, id)
   );
   CREATE INDEX entities_by_rev ON entities (user_id, rev);
   CREATE TABLE commands (
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     id TEXT NOT NULL,
     rev INTEGER NOT NULL,
     error TEXT,
     PRIMARY KEY (user_id, id)
   );`,
  `CREATE TABLE files (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     name TEXT NOT NULL,
     type TEXT NOT NULL,
     size INTEGER NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX files_by_user ON files (user_id, created_at);`,
  `ALTER TABLE users ADD COLUMN reminders_checked_at TEXT;`,
  `CREATE TABLE instance (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL
   );
   CREATE TABLE push_subscriptions (
     endpoint TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     p256dh TEXT NOT NULL,
     auth TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE INDEX push_by_user ON push_subscriptions (user_id);`,
  `CREATE TABLE feeds (
     user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
     token_hash TEXT NOT NULL UNIQUE,
     created_at TEXT NOT NULL
   );`,
  // Until now a server had one account, its owner's.
  `ALTER TABLE users ADD COLUMN owner INTEGER NOT NULL DEFAULT 0;
   UPDATE users SET owner = 1;
   CREATE TABLE invites (
     token_hash TEXT PRIMARY KEY,
     expires_at TEXT NOT NULL
   );`,
  // An entry names its project, not a user: whoever has the project can read it.
  `CREATE TABLE activity (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     at TEXT NOT NULL,
     actor_id TEXT NOT NULL,
     actor TEXT NOT NULL,
     event TEXT NOT NULL,
     kind TEXT NOT NULL,
     entity_id TEXT NOT NULL,
     project_id TEXT NOT NULL,
     task_id TEXT,
     title TEXT NOT NULL,
     detail TEXT NOT NULL
   );
   CREATE INDEX activity_by_project ON activity (project_id, seq);
   CREATE INDEX activity_by_task ON activity (task_id, seq);
   CREATE INDEX activity_by_entity ON activity (entity_id);`,
  // The tally outlives what was completed: deleting that clears the ids and keeps the day.
  `CREATE TABLE completions (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     day TEXT NOT NULL,
     task_id TEXT,
     project_id TEXT
   );
   CREATE INDEX completions_by_user ON completions (user_id, day);
   CREATE INDEX completions_by_task ON completions (task_id);
   CREATE INDEX completions_by_project ON completions (project_id);`,
  `CREATE TABLE tokens (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     token_hash TEXT NOT NULL UNIQUE,
     name TEXT NOT NULL,
     access TEXT NOT NULL CHECK (access IN ('read', 'write')),
     created_at TEXT NOT NULL,
     last_used_at TEXT
   );
   CREATE INDEX tokens_by_user ON tokens (user_id);`,
  `CREATE TABLE webhooks (
     id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     url TEXT NOT NULL,
     secret TEXT NOT NULL,
     topics TEXT NOT NULL,
     created_at TEXT NOT NULL,
     active INTEGER NOT NULL DEFAULT 1,
     failures INTEGER NOT NULL DEFAULT 0,
     next_at TEXT,
     last_sent_at TEXT,
     last_error TEXT
   );
   CREATE INDEX webhooks_by_user ON webhooks (user_id);
   CREATE TABLE deliveries (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     id TEXT NOT NULL UNIQUE,
     webhook_id TEXT NOT NULL REFERENCES webhooks (id) ON DELETE CASCADE,
     body TEXT NOT NULL
   );
   CREATE INDEX deliveries_by_webhook ON deliveries (webhook_id, seq);`,
  `CREATE TABLE mail_addresses (
     secret TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     project_id TEXT
   );
   CREATE INDEX mail_addresses_by_user ON mail_addresses (user_id);`,
  `CREATE INDEX entities_by_id ON entities (id);`,
  // Records from before this count from the update on.
  `ALTER TABLE commands ADD COLUMN at TEXT NOT NULL DEFAULT '';
   UPDATE commands SET at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
   CREATE INDEX commands_by_time ON commands (at);
   ALTER TABLE entities ADD COLUMN removed_at TEXT;
   UPDATE entities SET removed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE data IS NULL;
   CREATE INDEX entities_by_removal ON entities (removed_at) WHERE removed_at IS NOT NULL;
   ALTER TABLE users ADD COLUMN forgotten_rev INTEGER NOT NULL DEFAULT 0;`,
  // Sessions from before go on; they learn their device and address when they are next used.
  `ALTER TABLE sessions ADD COLUMN id TEXT NOT NULL DEFAULT '';
   ALTER TABLE sessions ADD COLUMN last_seen_at TEXT NOT NULL DEFAULT '';
   ALTER TABLE sessions ADD COLUMN confirmed_at TEXT NOT NULL DEFAULT '';
   ALTER TABLE sessions ADD COLUMN address TEXT NOT NULL DEFAULT '';
   ALTER TABLE sessions ADD COLUMN device TEXT NOT NULL DEFAULT '';
   UPDATE sessions SET id = lower(hex(randomblob(16))), last_seen_at = created_at;
   CREATE UNIQUE INDEX sessions_by_id ON sessions (id);
   CREATE INDEX sessions_by_user ON sessions (user_id);
   ALTER TABLE push_subscriptions ADD COLUMN session_id TEXT;
   CREATE TABLE security_events (
     seq INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     at TEXT NOT NULL,
     event TEXT NOT NULL,
     address TEXT NOT NULL,
     device TEXT NOT NULL
   );
   CREATE INDEX security_events_by_user ON security_events (user_id, seq);
   CREATE INDEX security_events_by_time ON security_events (at);`,
  `CREATE TABLE two_step (
     user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
     secret TEXT NOT NULL,
     enabled INTEGER NOT NULL DEFAULT 0,
     last_step INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE recovery_codes (
     user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     hash TEXT NOT NULL,
     PRIMARY KEY (user_id, hash)
   );`,
  `CREATE TABLE password_resets (
     token_hash TEXT PRIMARY KEY,
     user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     by_email INTEGER NOT NULL,
     ends_two_step INTEGER NOT NULL,
     created_at TEXT NOT NULL,
     expires_at TEXT NOT NULL
   );
   CREATE INDEX password_resets_by_user ON password_resets (user_id);
   CREATE TABLE recovery_addresses (
     user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
     address TEXT NOT NULL
   );
   ALTER TABLE tokens ADD COLUMN expires_at TEXT;`,
];

/** Read a string column. */
function text(row: Record<string, SQLOutputValue>, column: string): string {
  const value = row[column];
  return typeof value === "string" ? value : String(value);
}

/** Read an integer column. */
function integer(row: Record<string, SQLOutputValue>, column: string): number {
  return Number(row[column]);
}

/** Read a nullable string column. */
function nullableText(
  row: Record<string, SQLOutputValue>,
  column: string,
): string | null {
  const value = row[column];
  return value === null || value === undefined ? null : String(value);
}

/** Read a user. */
function userOf(row: Record<string, SQLOutputValue>): UserRecord {
  return {
    id: text(row, "id"),
    name: text(row, "name"),
    passwordHash: text(row, "password_hash"),
    createdAt: text(row, "created_at"),
    rev: integer(row, "rev"),
    owner: integer(row, "owner") === 1,
  };
}

/** Read a session. */
function sessionOf(row: Record<string, SQLOutputValue>): SessionRecord {
  return {
    id: text(row, "id"),
    tokenHash: text(row, "token_hash"),
    userId: text(row, "user_id"),
    createdAt: text(row, "created_at"),
    expiresAt: text(row, "expires_at"),
    lastSeenAt: text(row, "last_seen_at"),
    confirmedAt: text(row, "confirmed_at"),
    address: text(row, "address"),
    device: text(row, "device"),
  };
}

/** Read an API token. */
function tokenOf(row: Record<string, SQLOutputValue>): TokenRecord {
  return {
    id: text(row, "id"),
    name: text(row, "name"),
    access: text(row, "access") === "write" ? "write" : "read",
    createdAt: text(row, "created_at"),
    lastUsedAt: nullableText(row, "last_used_at"),
    expiresAt: nullableText(row, "expires_at"),
  };
}

/** Read a link that sets a new password. */
function resetOf(row: Record<string, SQLOutputValue>): PasswordResetRecord {
  return {
    userId: text(row, "user_id"),
    byEmail: integer(row, "by_email") === 1,
    endsTwoStep: integer(row, "ends_two_step") === 1,
    createdAt: text(row, "created_at"),
    expiresAt: text(row, "expires_at"),
  };
}

/** Read a webhook. */
function webhookOf(row: Record<string, SQLOutputValue>): WebhookRecord {
  return {
    id: text(row, "id"),
    userId: text(row, "user_id"),
    url: text(row, "url"),
    secret: text(row, "secret"),
    topics: text(row, "topics").split(" "),
    createdAt: text(row, "created_at"),
    active: integer(row, "active") === 1,
    failures: integer(row, "failures"),
    nextAt: nullableText(row, "next_at"),
    lastSentAt: nullableText(row, "last_sent_at"),
    lastError: nullableText(row, "last_error"),
  };
}

/** The ids of the files a copy of the database names. */
export function fileIdsIn(copy: string): string[] {
  const db = new DatabaseSync(copy, { readOnly: true });
  try {
    return db
      .prepare("SELECT id FROM files")
      .all()
      .map((row) => text(row, "id"));
  } finally {
    db.close();
  }
}

/** All persistent state of one Waymark instance, in one SQLite file. */
export class SqliteStore {
  readonly #db: DatabaseSync;

  /**
   * Open (creating if needed) the database in `dataDir`, or an in-memory one for `:memory:`.
   */
  constructor(dataDir: string) {
    if (dataDir === ":memory:") {
      this.#db = new DatabaseSync(":memory:");
    } else {
      // Password hashes and everyone's tasks are in there, so a new one is for its owner only.
      mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      this.#db = new DatabaseSync(path.join(dataDir, "waymark.db"));
      this.#db.exec("PRAGMA journal_mode = WAL");
    }
    this.#db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000");
    this.#migrate();
  }

  /** Apply schema migrations not yet recorded in `user_version`. */
  #migrate(): void {
    const row = this.#db.prepare("PRAGMA user_version").get();
    const version = row === undefined ? 0 : integer(row, "user_version");
    MIGRATIONS.slice(version).forEach((sql, offset) => {
      this.transaction(() => {
        this.#db.exec(sql);
        this.#db.exec(`PRAGMA user_version = ${String(version + offset + 1)}`);
      });
    });
  }

  /** Run `work` in a transaction, rolling back if it throws. */
  transaction<T>(work: () => T): T {
    this.#db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      this.#db.exec("COMMIT");
      return result;
    } catch (error: unknown) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
  }

  /** Write a copy of the whole database, as it is now, to a file that does not exist yet. */
  copyTo(file: string): void {
    this.#db.prepare("VACUUM INTO ?").run(file);
    const copy = new DatabaseSync(file);
    try {
      // A server started from the copy makes an epoch of its own.
      copy.prepare("DELETE FROM instance WHERE key = ?").run(EPOCH);
    } finally {
      copy.close();
    }
  }

  /**
   * Names this run of revisions. A restored backup counts on from an older revision, so the
   * same number can mean something else; its different epoch tells devices to start over.
   */
  epoch(): string {
    const known = this.instanceValue(EPOCH);
    if (known !== null) {
      return known;
    }
    const made = randomUUID();
    this.setInstanceValue(EPOCH, made);
    return made;
  }

  /** Close the database. */
  close(): void {
    this.#db.close();
  }

  // ------------------------------------------------------------ users

  /** How many users exist. */
  countUsers(): number {
    const row = this.#db.prepare("SELECT COUNT(*) AS n FROM users").get();
    return row === undefined ? 0 : integer(row, "n");
  }

  /** Every user id. */
  userIds(): string[] {
    return this.#db
      .prepare("SELECT id FROM users")
      .all()
      .map((row) => text(row, "id"));
  }

  /** Every user, in the order they joined. */
  users(): UserRecord[] {
    return this.#db
      .prepare("SELECT * FROM users ORDER BY created_at, rowid")
      .all()
      .map(userOf);
  }

  /** Insert a user. */
  insertUser(user: UserRecord): void {
    this.#db
      .prepare(
        "INSERT INTO users (id, name, password_hash, created_at, rev, owner) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        user.id,
        user.name,
        user.passwordHash,
        user.createdAt,
        user.rev,
        user.owner ? 1 : 0,
      );
  }

  /** Delete a user with everything stored for them. */
  deleteUser(userId: string): void {
    this.#db.prepare("DELETE FROM users WHERE id = ?").run(userId);
  }

  /** Find a user by id or by name (ignoring case). */
  findUser(by: { id: string } | { name: string }): UserRecord | null {
    const row =
      "id" in by
        ? this.#db.prepare("SELECT * FROM users WHERE id = ?").get(by.id)
        : this.#db.prepare("SELECT * FROM users WHERE name = ?").get(by.name);
    return row === undefined ? null : userOf(row);
  }

  /** Replace a user's password hash unless it changed meanwhile; returns whether it did not. */
  replacePassword(userId: string, from: string, to: string): boolean {
    const { changes } = this.#db
      .prepare(
        "UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?",
      )
      .run(to, userId, from);
    return Number(changes) > 0;
  }

  /** Set a user's current revision. */
  setUserRev(userId: string, rev: number): void {
    this.#db.prepare("UPDATE users SET rev = ? WHERE id = ?").run(rev, userId);
  }

  /** When a user's reminders were last checked, or null before the first check. */
  remindersCheckedAt(userId: string): string | null {
    const row = this.#db
      .prepare("SELECT reminders_checked_at FROM users WHERE id = ?")
      .get(userId);
    return row === undefined ? null : nullableText(row, "reminders_checked_at");
  }

  /** Record when a user's reminders were checked. */
  setRemindersCheckedAt(userId: string, at: string): void {
    this.#db
      .prepare("UPDATE users SET reminders_checked_at = ? WHERE id = ?")
      .run(at, userId);
  }

  // ------------------------------------------------------------ invites

  /** Store an invite by the hash of its secret. */
  insertInvite(tokenHash: string, expiresAt: string): void {
    this.#db
      .prepare("INSERT INTO invites (token_hash, expires_at) VALUES (?, ?)")
      .run(tokenHash, expiresAt);
  }

  /** Whether an invite can still be used at `now`. */
  hasInvite(tokenHash: string, now: string): boolean {
    return (
      this.#db
        .prepare(
          "SELECT 1 FROM invites WHERE token_hash = ? AND expires_at > ?",
        )
        .get(tokenHash, now) !== undefined
    );
  }

  /** Remove a used invite. */
  deleteInvite(tokenHash: string): void {
    this.#db.prepare("DELETE FROM invites WHERE token_hash = ?").run(tokenHash);
  }

  /** Remove invites that expired before `now`. */
  deleteExpiredInvites(now: string): void {
    this.#db.prepare("DELETE FROM invites WHERE expires_at <= ?").run(now);
  }

  // ------------------------------------------------------------ sessions

  /** Store a session by the hash of its token. */
  insertSession(session: SessionRecord): void {
    this.#db
      .prepare(
        `INSERT INTO sessions (token_hash, id, user_id, created_at, expires_at,
           last_seen_at, confirmed_at, address, device)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        session.tokenHash,
        session.id,
        session.userId,
        session.createdAt,
        session.expiresAt,
        session.lastSeenAt,
        session.confirmedAt,
        session.address,
        session.device,
      );
  }

  /** Find a session by the hash of its token. */
  findSession(tokenHash: string): SessionRecord | null {
    const row = this.#db
      .prepare("SELECT * FROM sessions WHERE token_hash = ?")
      .get(tokenHash);
    return row === undefined ? null : sessionOf(row);
  }

  /** A user's sessions that are not over at `now`, last used first. */
  sessions(userId: string, now: string): SessionRecord[] {
    return this.#db
      .prepare(
        `SELECT * FROM sessions WHERE user_id = ? AND expires_at >= ?
         ORDER BY last_seen_at DESC, rowid DESC`,
      )
      .all(userId, now)
      .map(sessionOf);
  }

  /** Record when and from where a session was used. */
  setSessionSeen(
    id: string,
    at: string,
    { address, device }: Pick<SessionRecord, "address" | "device">,
  ): void {
    this.#db
      .prepare(
        "UPDATE sessions SET last_seen_at = ?, address = ?, device = ? WHERE id = ?",
      )
      .run(at, address, device, id);
  }

  /** Record when the password was given in a session. */
  setSessionConfirmed(id: string, at: string): void {
    this.#db
      .prepare("UPDATE sessions SET confirmed_at = ? WHERE id = ?")
      .run(at, id);
  }

  /** Give a session another token, by its hash. */
  setSessionToken(id: string, tokenHash: string): void {
    this.#db
      .prepare("UPDATE sessions SET token_hash = ? WHERE id = ?")
      .run(tokenHash, id);
  }

  /** Remove one of a user's sessions, and the notifications its device gets. */
  deleteSession(userId: string, id: string): void {
    this.#db
      .prepare(
        "DELETE FROM push_subscriptions WHERE user_id = ? AND session_id = ?",
      )
      .run(userId, id);
    // One from before devices were told apart may be this one's. It is asked to open Waymark
    // instead of getting reminders, which puts it right if it is another's.
    this.#db
      .prepare(
        "UPDATE push_subscriptions SET session_id = '' WHERE user_id = ? AND session_id IS NULL",
      )
      .run(userId);
    this.#db
      .prepare("DELETE FROM sessions WHERE user_id = ? AND id = ?")
      .run(userId, id);
  }

  /**
   * Remove all of a user's sessions but one, and the notifications of every other device.
   * @returns How many that were not over at `now` went.
   */
  deleteOtherSessions(userId: string, keepId: string, now: string): number {
    this.#db
      .prepare(
        "DELETE FROM push_subscriptions WHERE user_id = ? AND session_id IS NOT ?",
      )
      .run(userId, keepId);
    const live = this.sessions(userId, now).filter(({ id }) => id !== keepId);
    this.#db
      .prepare("DELETE FROM sessions WHERE user_id = ? AND id <> ?")
      .run(userId, keepId);
    return live.length;
  }

  /** Remove sessions that expired before `now`. */
  deleteExpiredSessions(now: string): void {
    this.#db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now);
  }

  // ------------------------------------------------------------ password resets

  /** Store a link that sets a new password, by the hash of its secret. */
  insertPasswordReset(tokenHash: string, reset: PasswordResetRecord): void {
    this.#db
      .prepare(
        `INSERT INTO password_resets (token_hash, user_id, by_email, ends_two_step, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        tokenHash,
        reset.userId,
        reset.byEmail ? 1 : 0,
        reset.endsTwoStep ? 1 : 0,
        reset.createdAt,
        reset.expiresAt,
      );
  }

  /** Find a link that sets a new password by the hash of its secret, also one that is over. */
  findPasswordReset(tokenHash: string): PasswordResetRecord | null {
    const row = this.#db
      .prepare("SELECT * FROM password_resets WHERE token_hash = ?")
      .get(tokenHash);
    return row === undefined ? null : resetOf(row);
  }

  /** The links made for a user, newest first. */
  passwordResets(userId: string): PasswordResetRecord[] {
    return this.#db
      .prepare(
        "SELECT * FROM password_resets WHERE user_id = ? ORDER BY created_at DESC",
      )
      .all(userId)
      .map(resetOf);
  }

  /**
   * End the links made for a user, which still count towards how many were emailed.
   * @param userId - Whose links.
   * @param now - The time.
   * @param emailedBut - Leave this one, and those that were not emailed.
   */
  endPasswordResets(userId: string, now: string, emailedBut?: string): void {
    this.#db
      .prepare(
        `UPDATE password_resets SET expires_at = MIN(expires_at, ?)
         WHERE user_id = ? AND by_email >= ? AND token_hash <> ?`,
      )
      .run(now, userId, emailedBut === undefined ? 0 : 1, emailedBut ?? "");
  }

  /** Forget one link. */
  deletePasswordReset(tokenHash: string): void {
    this.#db
      .prepare("DELETE FROM password_resets WHERE token_hash = ?")
      .run(tokenHash);
  }

  /** Remove links that ended before a time. */
  deleteOldPasswordResets(before: string): void {
    this.#db
      .prepare("DELETE FROM password_resets WHERE expires_at < ?")
      .run(before);
  }

  /** Where a user gets links that set a new password, or null. */
  recoveryAddress(userId: string): string | null {
    const row = this.#db
      .prepare("SELECT address FROM recovery_addresses WHERE user_id = ?")
      .get(userId);
    return row === undefined ? null : text(row, "address");
  }

  /** Change or remove where a user gets links that set a new password. */
  setRecoveryAddress(userId: string, address: string | null): void {
    if (address === null) {
      this.#db
        .prepare("DELETE FROM recovery_addresses WHERE user_id = ?")
        .run(userId);
    } else {
      this.#db
        .prepare(
          "INSERT OR REPLACE INTO recovery_addresses (user_id, address) VALUES (?, ?)",
        )
        .run(userId, address);
    }
  }

  // ------------------------------------------------------------ two-step sign-in

  /** A user's authenticator app, or null. */
  findTwoStep(userId: string): TwoStepRecord | null {
    const row = this.#db
      .prepare(
        "SELECT secret, enabled, last_step FROM two_step WHERE user_id = ?",
      )
      .get(userId);
    return row === undefined
      ? null
      : {
          secret: text(row, "secret"),
          enabled: integer(row, "enabled") === 1,
          lastStep: integer(row, "last_step"),
        };
  }

  /** Remember an authenticator app that has not shown yet that it works. */
  putTwoStep(userId: string, secret: string): void {
    this.#db
      .prepare(
        "INSERT OR REPLACE INTO two_step (user_id, secret) VALUES (?, ?)",
      )
      .run(userId, secret);
  }

  /**
   * Ask for codes from now on, and take none up to this time step any more.
   * @returns False when one of this step or later was used already.
   */
  useTwoStepCode(userId: string, step: number): boolean {
    return (
      this.#db
        .prepare(
          "UPDATE two_step SET enabled = 1, last_step = ? WHERE user_id = ? AND last_step < ?",
        )
        .run(step, userId, step).changes === 1
    );
  }

  /** Forget a user's authenticator app and recovery codes. */
  deleteTwoStep(userId: string): void {
    this.#db.prepare("DELETE FROM two_step WHERE user_id = ?").run(userId);
    this.replaceRecoveryCodes(userId, []);
  }

  /** Replace a user's recovery codes, given as hashes. */
  replaceRecoveryCodes(userId: string, hashes: readonly string[]): void {
    this.#db
      .prepare("DELETE FROM recovery_codes WHERE user_id = ?")
      .run(userId);
    const insert = this.#db.prepare(
      "INSERT INTO recovery_codes (user_id, hash) VALUES (?, ?)",
    );
    for (const hash of hashes) {
      insert.run(userId, hash);
    }
  }

  /** How many recovery codes a user has left. */
  countRecoveryCodes(userId: string): number {
    const row = this.#db
      .prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ?")
      .get(userId);
    return row === undefined ? 0 : integer(row, "n");
  }

  /** Whether a recovery code can be used. */
  hasRecoveryCode(userId: string, hash: string): boolean {
    return (
      this.#db
        .prepare("SELECT 1 FROM recovery_codes WHERE user_id = ? AND hash = ?")
        .get(userId, hash) !== undefined
    );
  }

  /** Use a recovery code up; returns whether it was there. */
  deleteRecoveryCode(userId: string, hash: string): boolean {
    return (
      this.#db
        .prepare("DELETE FROM recovery_codes WHERE user_id = ? AND hash = ?")
        .run(userId, hash).changes === 1
    );
  }

  // ------------------------------------------------------------ security events

  /** Record something that happened to an account's security. */
  insertSecurityEvent(userId: string, event: SecurityEventRecord): void {
    this.#db
      .prepare(
        "INSERT INTO security_events (user_id, at, event, address, device) VALUES (?, ?, ?, ?, ?)",
      )
      .run(userId, event.at, event.event, event.address, event.device);
  }

  /** What happened to an account's security, newest first. */
  securityEvents(userId: string, limit: number): SecurityEventRecord[] {
    return this.#db
      .prepare(
        "SELECT * FROM security_events WHERE user_id = ? ORDER BY seq DESC LIMIT ?",
      )
      .all(userId, limit)
      .map((row) => ({
        at: text(row, "at"),
        event: text(row, "event"),
        address: text(row, "address"),
        device: text(row, "device"),
      }));
  }

  /** When something last happened to an account's security, from anywhere or one place, or null. */
  lastSecurityEvent(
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
    return row === undefined ? null : text(row, "at");
  }

  /** Remove what happened before a time. */
  deleteSecurityEvents(before: string): void {
    this.#db.prepare("DELETE FROM security_events WHERE at < ?").run(before);
  }

  // ------------------------------------------------------------ entities

  /** Every live (not purged) entity row of a user. */
  liveEntities(userId: string): EntityRow[] {
    return this.#db
      .prepare(
        "SELECT kind, id, rev, data FROM entities WHERE user_id = ? AND data IS NOT NULL",
      )
      .all(userId)
      .map((row) => this.#entityRow(row));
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
  entitiesSince(userId: string, rev: number): EntityRow[] {
    return this.#db
      .prepare(
        "SELECT kind, id, rev, data FROM entities WHERE user_id = ? AND rev > ? ORDER BY rev",
      )
      .all(userId, rev)
      .map((row) => this.#entityRow(row));
  }

  /** Insert or replace an entity row; `at` is when it was removed, if it was. */
  putEntity(userId: string, row: EntityRow, at: string): void {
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
  #entityRow(row: Record<string, SQLOutputValue>): EntityRow {
    return {
      kind: text(row, "kind"),
      id: text(row, "id"),
      rev: integer(row, "rev"),
      data: nullableText(row, "data"),
    };
  }

  // ------------------------------------------------------------ history

  /** Add a history entry. */
  insertActivity(row: Omit<ActivityRow, "seq">): void {
    this.#db
      .prepare(
        `INSERT INTO activity
           (at, actor_id, actor, event, kind, entity_id, project_id, task_id, title, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.at,
        row.actorId,
        row.actor,
        row.event,
        row.kind,
        row.entityId,
        row.projectId,
        row.taskId,
        row.title,
        row.detail,
      );
  }

  /** History entries, newest first. */
  activity(query: ActivityQuery): ActivityRow[] {
    return this.#db
      .prepare(
        `SELECT * FROM activity
         WHERE project_id IN (SELECT value FROM json_each(:projects))
           AND (:task IS NULL OR task_id = :task)
           AND (:actor IS NULL OR actor_id = :actor)
           AND (:event IS NULL OR event = :event)
           AND (:before IS NULL OR seq < :before)
         ORDER BY seq DESC LIMIT :limit`,
      )
      .all({
        projects: JSON.stringify(query.projectIds),
        task: query.taskId,
        actor: query.actorId,
        event: query.event,
        before: query.before,
        limit: query.limit,
      })
      .map((row) => ({
        seq: integer(row, "seq"),
        at: text(row, "at"),
        actorId: text(row, "actor_id"),
        actor: text(row, "actor"),
        event: text(row, "event"),
        kind: text(row, "kind"),
        entityId: text(row, "entity_id"),
        projectId: text(row, "project_id"),
        taskId: nullableText(row, "task_id"),
        title: text(row, "title"),
        detail: text(row, "detail"),
      }));
  }

  /** Remove the history of something that was deleted for good, and of what was in it. */
  deleteActivityOf(id: string): void {
    this.#db
      .prepare(
        `DELETE FROM activity
         WHERE (entity_id = :id AND kind <> 'member') OR task_id = :id OR project_id = :id`,
      )
      .run({ id });
  }

  /** Remove the history of projects and teams that nobody has any more. */
  deleteOrphanedActivity(): void {
    this.#db.exec(
      `DELETE FROM activity WHERE project_id NOT IN (
         SELECT id FROM entities WHERE kind IN ('project', 'team') AND data IS NOT NULL
       )`,
    );
  }

  // ------------------------------------------------------------ completions

  /** Count a task someone completed; null stands for one that is not known. */
  insertCompletion(
    userId: string,
    day: string,
    taskId: string | null,
    projectId: string | null,
  ): void {
    this.#db
      .prepare(
        "INSERT INTO completions (user_id, day, task_id, project_id) VALUES (?, ?, ?, ?)",
      )
      .run(userId, day, taskId, projectId);
  }

  /** Take back the last time a task was completed, whoever did it. */
  deleteLastCompletion(taskId: string): void {
    this.#db
      .prepare(
        `DELETE FROM completions WHERE seq =
           (SELECT MAX(seq) FROM completions WHERE task_id = ?)`,
      )
      .run(taskId);
  }

  /** Keep the count of completions of something deleted for good, but not what it was. */
  forgetCompletionsOf(id: string): void {
    this.#db
      .prepare("UPDATE completions SET task_id = NULL WHERE task_id = ?")
      .run(id);
    this.#db
      .prepare("UPDATE completions SET project_id = NULL WHERE project_id = ?")
      .run(id);
  }

  /** How many tasks someone completed, by day and project. */
  completionTallies(userId: string): DayTally[] {
    return this.#db
      .prepare(
        `SELECT day, project_id, COUNT(*) AS count FROM completions
         WHERE user_id = ? GROUP BY day, project_id ORDER BY day`,
      )
      .all(userId)
      .map((row) => ({
        day: text(row, "day"),
        projectId: nullableText(row, "project_id"),
        count: integer(row, "count"),
      }));
  }

  // ------------------------------------------------------------ files

  /** The ids of a user's files. */
  fileIds(userId: string): string[] {
    return this.#db
      .prepare("SELECT id FROM files WHERE user_id = ?")
      .all(userId)
      .map((row) => text(row, "id"));
  }

  /** Record a stored file. */
  insertFile(file: FileRecord): void {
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
  findFile(id: string): FileRecord | null {
    const row = this.#db.prepare("SELECT * FROM files WHERE id = ?").get(id);
    return row === undefined ? null : this.#fileRecord(row);
  }

  /** Files created before `before`, across all users. */
  filesBefore(before: string): FileRecord[] {
    return this.#db
      .prepare("SELECT * FROM files WHERE created_at < ?")
      .all(before)
      .map((row) => this.#fileRecord(row));
  }

  /** Hand a file to another user. */
  setFileUser(id: string, userId: string): void {
    this.#db
      .prepare("UPDATE files SET user_id = ? WHERE id = ?")
      .run(userId, id);
  }

  /** Forget a stored file. */
  deleteFile(id: string): void {
    this.#db.prepare("DELETE FROM files WHERE id = ?").run(id);
  }

  /** Map a result row to a file record. */
  #fileRecord(row: Record<string, SQLOutputValue>): FileRecord {
    return {
      id: text(row, "id"),
      userId: text(row, "user_id"),
      name: text(row, "name"),
      type: text(row, "type"),
      size: integer(row, "size"),
      createdAt: text(row, "created_at"),
    };
  }

  // ------------------------------------------------------------ push

  /** A value kept for the whole server, or null. */
  instanceValue(key: string): string | null {
    const row = this.#db
      .prepare("SELECT value FROM instance WHERE key = ?")
      .get(key);
    return row === undefined ? null : text(row, "value");
  }

  /** Keep a value for the whole server. */
  setInstanceValue(key: string, value: string): void {
    this.#db
      .prepare(
        `INSERT INTO instance (key, value) VALUES (?, ?)
         ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, value);
  }

  /**
   * The devices of a user that get push notifications, and whether their session goes on at
   * `now`. One without a session counts as signed in while its user is anywhere. Leaves out
   * those that were told that theirs is over.
   */
  pushSubscriptions(userId: string, now: string): SubscriptionRecord[] {
    return this.#db
      .prepare(
        `SELECT endpoint, p256dh, auth, session_id, EXISTS (
           SELECT 1 FROM sessions
           WHERE sessions.user_id = subscribed.user_id AND expires_at >= ?
             AND (id = session_id OR session_id IS NULL)
         ) AS signed_in
         FROM push_subscriptions AS subscribed
         WHERE user_id = ? AND session_id IS NOT '${TOLD}'`,
      )
      .all(now, userId)
      .map((row) => ({
        sessionId: nullableText(row, "session_id"),
        signedIn: integer(row, "signed_in") === 1,
        endpoint: text(row, "endpoint"),
        p256dh: text(row, "p256dh"),
        auth: text(row, "auth"),
      }));
  }

  /** Whose device this is, or null when it is not known. */
  pushUser(endpoint: string): string | null {
    const row = this.#db
      .prepare("SELECT user_id FROM push_subscriptions WHERE endpoint = ?")
      .get(endpoint);
    return row === undefined ? null : text(row, "user_id");
  }

  /** Record a device and its session; a device belongs to whoever subscribed on it last. */
  putPushSubscription(
    userId: string,
    sessionId: string,
    device: PushRecord,
    at: string,
  ): void {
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
  deletePushSubscription(userId: string, endpoint: string): void {
    this.#db
      .prepare(
        "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?",
      )
      .run(userId, endpoint);
  }

  /** Send nothing more to a device, but remember whose it is, so that signing in there renews it. */
  silenceSubscription({ endpoint, sessionId }: SubscriptionRecord): void {
    this.#db
      .prepare(
        "UPDATE push_subscriptions SET session_id = ? WHERE endpoint = ? AND session_id IS ?",
      )
      .run(TOLD, endpoint, sessionId);
  }

  /** Forget a device, unless it was subscribed again with another session since it was read. */
  deleteStaleSubscription({ endpoint, sessionId }: SubscriptionRecord): void {
    this.#db
      .prepare(
        "DELETE FROM push_subscriptions WHERE endpoint = ? AND session_id IS ?",
      )
      .run(endpoint, sessionId);
  }

  // ------------------------------------------------------------ feeds

  /** Whether a user has a feed link. */
  hasFeed(userId: string): boolean {
    return (
      this.#db.prepare("SELECT 1 FROM feeds WHERE user_id = ?").get(userId) !==
      undefined
    );
  }

  /** Store a user's feed link by the hash of its secret, replacing any earlier one. */
  putFeed(userId: string, tokenHash: string, at: string): void {
    this.#db
      .prepare(
        `INSERT INTO feeds (user_id, token_hash, created_at) VALUES (?, ?, ?)
         ON CONFLICT (user_id) DO UPDATE SET
           token_hash = excluded.token_hash, created_at = excluded.created_at`,
      )
      .run(userId, tokenHash, at);
  }

  /** Remove a user's feed link. */
  deleteFeed(userId: string): void {
    this.#db.prepare("DELETE FROM feeds WHERE user_id = ?").run(userId);
  }

  /** The user a feed link belongs to, or null. */
  findFeedUser(tokenHash: string): string | null {
    const row = this.#db
      .prepare("SELECT user_id FROM feeds WHERE token_hash = ?")
      .get(tokenHash);
    return row === undefined ? null : text(row, "user_id");
  }

  // ------------------------------------------------------------ tokens

  /** A user's API tokens, oldest first. */
  tokens(userId: string): TokenRecord[] {
    return this.#db
      .prepare(
        "SELECT * FROM tokens WHERE user_id = ? ORDER BY created_at, rowid",
      )
      .all(userId)
      .map(tokenOf);
  }

  /** Store an API token by the hash of its secret. */
  insertToken(userId: string, tokenHash: string, token: TokenRecord): void {
    this.#db
      .prepare(
        `INSERT INTO tokens (id, user_id, token_hash, name, access, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        token.id,
        userId,
        tokenHash,
        token.name,
        token.access,
        token.createdAt,
        token.expiresAt,
      );
  }

  /** The API token behind a secret's hash and whose it is, or null. */
  findToken(tokenHash: string): { userId: string; token: TokenRecord } | null {
    const row = this.#db
      .prepare("SELECT * FROM tokens WHERE token_hash = ?")
      .get(tokenHash);
    return row === undefined
      ? null
      : { userId: text(row, "user_id"), token: tokenOf(row) };
  }

  /** Record when an API token was used. */
  setTokenUsed(id: string, at: string): void {
    this.#db
      .prepare("UPDATE tokens SET last_used_at = ? WHERE id = ?")
      .run(at, id);
  }

  /** Remove one of a user's API tokens. */
  deleteToken(userId: string, id: string): void {
    this.#db
      .prepare("DELETE FROM tokens WHERE user_id = ? AND id = ?")
      .run(userId, id);
  }

  // ------------------------------------------------------------ webhooks

  /** Everyone's webhooks, oldest first. */
  webhooks(): WebhookRecord[] {
    return this.#db
      .prepare("SELECT * FROM webhooks ORDER BY created_at, rowid")
      .all()
      .map(webhookOf);
  }

  /** Store a new webhook. */
  insertWebhook(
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
  setWebhookHealth(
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
  deleteWebhook(id: string): void {
    this.#db.prepare("DELETE FROM webhooks WHERE id = ?").run(id);
  }

  /** Put a message at the end of a webhook's line. */
  queueDelivery(webhookId: string, { id, body }: DeliveryRecord): void {
    this.#db
      .prepare("INSERT INTO deliveries (id, webhook_id, body) VALUES (?, ?, ?)")
      .run(id, webhookId, body);
  }

  /** The message at the front of a webhook's line, or null. */
  nextDelivery(webhookId: string): DeliveryRecord | null {
    const row = this.#db
      .prepare(
        "SELECT id, body FROM deliveries WHERE webhook_id = ? ORDER BY seq LIMIT 1",
      )
      .get(webhookId);
    return row === undefined
      ? null
      : { id: text(row, "id"), body: text(row, "body") };
  }

  /** How many messages wait for a webhook. */
  countDeliveries(webhookId: string): number {
    const row = this.#db
      .prepare("SELECT COUNT(*) AS count FROM deliveries WHERE webhook_id = ?")
      .get(webhookId);
    return row === undefined ? 0 : integer(row, "count");
  }

  /** Take a delivered message out of the line. */
  deleteDelivery(id: string): void {
    this.#db.prepare("DELETE FROM deliveries WHERE id = ?").run(id);
  }

  /** Empty a webhook's line. */
  clearDeliveries(webhookId: string): void {
    this.#db
      .prepare("DELETE FROM deliveries WHERE webhook_id = ?")
      .run(webhookId);
  }

  // ------------------------------------------------------------ mail addresses

  /** Every address that turns email into tasks, oldest first. */
  mailAddresses(): MailAddressRecord[] {
    return this.#db
      .prepare("SELECT * FROM mail_addresses ORDER BY rowid")
      .all()
      .map((row) => ({
        secret: text(row, "secret"),
        userId: text(row, "user_id"),
        projectId: nullableText(row, "project_id"),
      }));
  }

  /** Store an address. */
  insertMailAddress({ secret, userId, projectId }: MailAddressRecord): void {
    this.#db
      .prepare(
        "INSERT INTO mail_addresses (secret, user_id, project_id) VALUES (?, ?, ?)",
      )
      .run(secret, userId, projectId);
  }

  /** Remove an address. */
  deleteMailAddress(secret: string): void {
    this.#db.prepare("DELETE FROM mail_addresses WHERE secret = ?").run(secret);
  }

  // ------------------------------------------------------------ command log

  /** Find a command a user already sent. */
  findCommand(userId: string, commandId: string): CommandRecord | null {
    const row = this.#db
      .prepare("SELECT rev, error FROM commands WHERE user_id = ? AND id = ?")
      .get(userId, commandId);
    return row === undefined
      ? null
      : { rev: integer(row, "rev"), error: nullableText(row, "error") };
  }

  /** Record a command's outcome, and when it came. */
  insertCommand(
    userId: string,
    commandId: string,
    record: CommandRecord,
    at: string,
  ): void {
    this.#db
      .prepare(
        "INSERT INTO commands (user_id, id, rev, error, at) VALUES (?, ?, ?, ?, ?)",
      )
      .run(userId, commandId, record.rev, record.error, at);
  }

  /** The revision up to which a user's removals are forgotten. */
  forgottenRev(userId: string): number {
    const row = this.#db
      .prepare("SELECT forgotten_rev FROM users WHERE id = ?")
      .get(userId);
    return row === undefined ? 0 : integer(row, "forgotten_rev");
  }

  /**
   * Forget the commands that came before a time, and what was removed for good by then.
   * @returns How many records went.
   */
  forgetBefore(at: string): number {
    return this.transaction(() => {
      // A device that has not heard of all of these can only start afresh.
      this.#db
        .prepare(
          `UPDATE users SET forgotten_rev = MAX(forgotten_rev, old.rev)
           FROM (SELECT user_id, MAX(rev) AS rev FROM entities WHERE removed_at < ? GROUP BY user_id) AS old
           WHERE users.id = old.user_id`,
        )
        .run(at);
      return ["entities WHERE removed_at < ?", "commands WHERE at < ?"]
        .map((old) =>
          Number(this.#db.prepare(`DELETE FROM ${old}`).run(at).changes),
        )
        .reduce((sum, count) => sum + count, 0);
    });
  }
}
