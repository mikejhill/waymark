/** @file How the database gets from each version of its layout to the next. */

import type { DatabaseSync } from "node:sqlite";

import { Rows } from "./rows.ts";

/** Brings a database up to the current layout. */
export class Migrations {
  /** The steps, oldest first. A released step never changes. */
  static readonly #steps: readonly string[] = [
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
    `CREATE TABLE home_assistant_users (
     home_assistant_id TEXT PRIMARY KEY,
     user_id TEXT NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE
   );`,
    // Someone added ahead of time has an account like any other, which nobody has opened yet.
    `ALTER TABLE users ADD COLUMN waiting INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE invites ADD COLUMN user_id TEXT REFERENCES users (id) ON DELETE CASCADE;
   CREATE INDEX invites_by_user ON invites (user_id);`,
    `CREATE TABLE assists (
     user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
     sealed_key TEXT NOT NULL,
     key_end TEXT NOT NULL,
     choices TEXT NOT NULL
   );
   CREATE TABLE meanings (
     user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
     task_id TEXT NOT NULL,
     hash TEXT NOT NULL,
     vector BLOB NOT NULL,
     PRIMARY KEY (user_id, task_id)
   ) WITHOUT ROWID;`,
    // Tokens from before keep exactly what they could do.
    `ALTER TABLE tokens ADD COLUMN scopes TEXT NOT NULL DEFAULT '';
   UPDATE tokens SET scopes = CASE access
     WHEN 'write' THEN 'tasks:read tasks:write projects:read projects:write delete'
     ELSE 'tasks:read projects:read' END;
   ALTER TABLE tokens DROP COLUMN access;
   ALTER TABLE sessions ADD COLUMN first_address TEXT NOT NULL DEFAULT '';`,
    // The history is read by when things happened, as past completions are written down later.
    `CREATE INDEX activity_by_time ON activity (at, seq);
   ALTER TABLE completions ADD COLUMN past INTEGER NOT NULL DEFAULT 0;`,
  ];

  readonly #db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.#db = db;
  }

  /** How many steps a database already has. */
  get version(): number {
    const row = this.#db.prepare("PRAGMA user_version").get();
    return row === undefined ? 0 : Rows.integer(row, "user_version");
  }

  /** Take every step that is not yet recorded in the database, each in a transaction of its own. */
  run(transact: (work: () => void) => void): void {
    const { version } = this;
    Migrations.#steps.slice(version).forEach((sql, offset) => {
      transact(() => {
        this.#db.exec(sql);
        this.#db.exec(`PRAGMA user_version = ${String(version + offset + 1)}`);
      });
    });
  }
}
