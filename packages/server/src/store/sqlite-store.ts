/** @file SQLite storage for users, sessions, entities, and the command log. */

import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { ActivityTable } from "./activity-table.ts";
import { AssistTable } from "./assist-table.ts";
import { CommandTable } from "./command-table.ts";
import { EntityTable } from "./entity-table.ts";
import { FeedTable } from "./feed-table.ts";
import { FileTable } from "./file-table.ts";
import { HomeAssistantTable } from "./home-assistant-table.ts";
import { InstanceTable } from "./instance-table.ts";
import { InviteTable } from "./invite-table.ts";
import { MailAddressTable } from "./mail-address-table.ts";
import { MeaningTable } from "./meaning-table.ts";
import { Migrations } from "./migrations.ts";
import { PasswordResetTable } from "./password-reset-table.ts";
import { PushTable } from "./push-table.ts";
import { Rows } from "./rows.ts";
import { SecurityEventTable } from "./security-event-table.ts";
import { SessionTable } from "./session-table.ts";
import { TokenTable } from "./token-table.ts";
import { TwoStepTable } from "./two-step-table.ts";
import { UserTable } from "./user-table.ts";
import { WebhookTable } from "./webhook-table.ts";

/** All persistent state of one Waymark instance, in one SQLite file. */
export class SqliteStore {
  /** Where the epoch is kept. */
  static readonly #epoch = "sync.epoch";

  readonly users: UserTable;
  readonly homeAssistant: HomeAssistantTable;
  readonly invites: InviteTable;
  readonly sessions: SessionTable;
  readonly resets: PasswordResetTable;
  readonly twoStep: TwoStepTable;
  readonly securityEvents: SecurityEventTable;
  readonly entities: EntityTable;
  readonly activity: ActivityTable;
  readonly files: FileTable;
  readonly instance: InstanceTable;
  readonly push: PushTable;
  readonly feeds: FeedTable;
  readonly tokens: TokenTable;
  readonly webhooks: WebhookTable;
  readonly mailAddresses: MailAddressTable;
  readonly assists: AssistTable;
  readonly meanings: MeaningTable;
  readonly commands: CommandTable;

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
    new Migrations(this.#db).run((work) => {
      this.transaction(work);
    });
    this.users = new UserTable(this.#db);
    this.homeAssistant = new HomeAssistantTable(this.#db);
    this.invites = new InviteTable(this.#db);
    this.sessions = new SessionTable(this.#db);
    this.resets = new PasswordResetTable(this.#db);
    this.twoStep = new TwoStepTable(this.#db);
    this.securityEvents = new SecurityEventTable(this.#db);
    this.entities = new EntityTable(this.#db);
    this.activity = new ActivityTable(this.#db);
    this.files = new FileTable(this.#db);
    this.instance = new InstanceTable(this.#db);
    this.push = new PushTable(this.#db);
    this.feeds = new FeedTable(this.#db);
    this.tokens = new TokenTable(this.#db);
    this.webhooks = new WebhookTable(this.#db);
    this.mailAddresses = new MailAddressTable(this.#db);
    this.assists = new AssistTable(this.#db);
    this.meanings = new MeaningTable(this.#db);
    this.commands = new CommandTable(this.#db);
  }

  /** The ids of the files a copy of the database names. */
  static fileIdsIn(copy: string): string[] {
    const db = new DatabaseSync(copy, { readOnly: true });
    try {
      return db
        .prepare("SELECT id FROM files")
        .all()
        .map((row) => Rows.text(row, "id"));
    } finally {
      db.close();
    }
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
      copy
        .prepare("DELETE FROM instance WHERE key = ?")
        .run(SqliteStore.#epoch);
    } finally {
      copy.close();
    }
  }

  /**
   * Names this run of revisions. A restored backup counts on from an older revision, so the
   * same number can mean something else; its different epoch tells devices to start over.
   */
  epoch(): string {
    const known = this.instance.get(SqliteStore.#epoch);
    if (known !== null) {
      return known;
    }
    const made = randomUUID();
    this.instance.set(SqliteStore.#epoch, made);
    return made;
  }

  /** Close the database. */
  close(): void {
    this.#db.close();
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
