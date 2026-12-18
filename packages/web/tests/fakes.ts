/** @file In-memory stand-ins for the server, device storage, and timers. */

import type { Attachment, Project } from "@waymark/core";
import {
  applyCommand,
  CommandError,
  emptyState,
  withChange,
  type Change,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import {
  OfflineError,
  ServerError,
  type ChangeSet,
  type PushRegistration,
  type SendResult,
  type SessionInfo,
  type Person,
  type SessionUser,
  type Snapshot,
  type SnapshotStorage,
  type Timers,
  type Transport,
  type BackupReport,
  type ImportSummary,
} from "../src/sync/index.js";

export const NOW = new Date(2026, 11, 17, 9, 30);
export const AT = "2026-12-17T09:00:00.000Z";

/** The Inbox every workspace starts with. */
export const INBOX: Project = {
  id: "inbox",
  name: "Inbox",
  description: "",
  color: "slate",
  parentId: null,
  order: "V",
  isInbox: true,
  favorite: false,
  archivedAt: null,
  collapsed: false,
  createdAt: AT,
  updatedAt: AT,
  deletedAt: null,
};

/** A server that applies commands like the real one, with switches for failures. */
export class FakeServer implements Transport {
  /** Nothing to import. */
  importArchive(): Promise<ImportSummary> {
    return Promise.resolve({
      projects: 0,
      tasks: 0,
      comments: 0,
      files: 0,
      skipped: 0,
    });
  }

  /** No backups. */
  backups(): Promise<BackupReport> {
    return Promise.resolve({ dir: "", keep: 0, backups: [] });
  }

  /** No backups. */
  makeBackup(): Promise<BackupReport> {
    return this.backups();
  }

  state: WorkspaceState = withChange(emptyState(), {
    kind: "project",
    id: INBOX.id,
    entity: INBOX,
  });
  log: { rev: number; change: Change }[] = [
    { rev: 1, change: { kind: "project", id: INBOX.id, entity: INBOX } },
  ];
  rev = 1;
  offline = false;
  signedOut = false;
  failure: Error | null = null;
  received: Command[] = [];
  uploads: string[] = [];

  /** Throw the configured failure, if any. */
  #check(): void {
    if (this.offline) {
      throw new OfflineError("offline");
    }
    if (this.signedOut) {
      throw new ServerError(401, "unauthorized", "Sign in to continue");
    }
    if (this.failure !== null) {
      throw this.failure;
    }
  }

  /** Apply a command as if another device sent it. */
  apply(command: Command): void {
    const result = applyCommand(this.state, command);
    this.state = result.state;
    for (const change of result.changes) {
      this.rev++;
      this.log.push({ rev: this.rev, change });
    }
  }

  /**
   *
   */
  session(): Promise<SessionInfo> {
    return Promise.resolve({
      setupRequired: false,
      user: { id: "u1", name: "Sam", owner: true },
    });
  }

  /**
   *
   */
  setup(name: string): Promise<SessionUser> {
    return Promise.resolve({ id: "u1", name, owner: true });
  }

  /**
   *
   */
  signIn(name: string): Promise<SessionUser> {
    return Promise.resolve({ id: "u1", name, owner: true });
  }

  /**
   *
   */
  signOut(): Promise<void> {
    return Promise.resolve();
  }

  /**
   *
   */
  changes(since: number): Promise<ChangeSet> {
    this.#check();
    const changes = this.log
      .filter((entry) => entry.rev > since)
      .map((entry) => entry.change);
    return Promise.resolve({ rev: this.rev, reset: since === 0, changes });
  }

  /**
   *
   */
  /** Store a file, keeping only its details. */
  upload(file: Blob, name: string): Promise<Attachment> {
    this.#check();
    this.uploads.push(name);
    return Promise.resolve({
      id: `file-${String(this.uploads.length)}`,
      name,
      type: file.type,
      size: file.size,
    });
  }

  /**
   *
   */
  async send(commands: readonly Command[], since: number): Promise<SendResult> {
    this.#check();
    const results = commands.map((command) => {
      this.received.push(command);
      try {
        this.apply(command);
        return { id: command.id, status: "applied" as const, error: null };
      } catch (error: unknown) {
        if (error instanceof CommandError) {
          return {
            id: command.id,
            status: "rejected" as const,
            error: error.message,
          };
        }
        throw error;
      }
    });
    return { ...(await this.changes(since)), results };
  }

  pushDevices: string[] = [];

  /** A fixed key. */
  pushKey(): Promise<string> {
    return Promise.resolve("AQID");
  }

  /** Remember a device. */
  pushSubscribe(registration: PushRegistration): Promise<void> {
    if (this.offline) {
      return Promise.reject(new OfflineError("offline"));
    }
    this.pushDevices.push(registration.endpoint);
    return Promise.resolve();
  }

  /** Join as a fixed user. */
  join(_token: string, name: string): Promise<SessionUser> {
    return Promise.resolve({ id: "u2", name, owner: false });
  }

  /** Nobody. */
  people(): Promise<readonly Person[]> {
    return Promise.resolve([]);
  }

  /** A fixed secret. */
  invite(): Promise<string> {
    return Promise.resolve("secret");
  }

  /** Do nothing. */
  removePerson(): Promise<void> {
    return Promise.resolve();
  }

  /** Do nothing. */
  addMember(): Promise<void> {
    return Promise.resolve();
  }

  /** Do nothing. */
  setRole(): Promise<void> {
    return Promise.resolve();
  }

  /** Do nothing. */
  removeMember(): Promise<void> {
    return Promise.resolve();
  }

  /** No history. */
  history(): Promise<{ entries: []; more: false }> {
    return Promise.resolve({ entries: [], more: false });
  }

  /** Nothing completed. */
  completions(): Promise<[]> {
    return Promise.resolve([]);
  }

  /** No tokens. */
  tokens(): Promise<[]> {
    return Promise.resolve([]);
  }

  /** A fixed secret. */
  createToken(): Promise<string> {
    return Promise.resolve("waymark_x");
  }

  /** Do nothing. */
  revokeToken(): Promise<void> {
    return Promise.resolve();
  }

  /** No mailbox. */
  mailAddresses(): Promise<{ configured: boolean; addresses: [] }> {
    return Promise.resolve({ configured: false, addresses: [] });
  }

  /** Do nothing. */
  createMailAddress(): Promise<void> {
    return Promise.resolve();
  }

  /** Do nothing. */
  removeMailAddress(): Promise<void> {
    return Promise.resolve();
  }

  /** Do nothing. */
  checkMail(): Promise<void> {
    return Promise.resolve();
  }

  /** No webhooks. */
  webhooks(): Promise<[]> {
    return Promise.resolve([]);
  }

  /** A fixed secret. */
  createWebhook(): Promise<string> {
    return Promise.resolve("whsec_x");
  }

  /** Do nothing. */
  webhookAction(): Promise<void> {
    return Promise.resolve();
  }

  /** No feed. */
  feedActive(): Promise<boolean> {
    return Promise.resolve(false);
  }

  /** A fixed link. */
  feedCreate(): Promise<string> {
    return Promise.resolve("/feeds/x.ics");
  }

  /** Do nothing. */
  feedRemove(): Promise<void> {
    return Promise.resolve();
  }

  /** No mail server. */
  mailConfigured(): Promise<boolean> {
    return Promise.resolve(false);
  }

  /** Do nothing. */
  mailTest(): Promise<void> {
    return Promise.resolve();
  }

  /** Forget a device. */
  pushUnsubscribe(endpoint: string): Promise<void> {
    this.pushDevices = this.pushDevices.filter((known) => known !== endpoint);
    return Promise.resolve();
  }

  /** Do nothing. */
  pushTest(): Promise<void> {
    return Promise.resolve();
  }
}

/** Device storage in memory. */
export class MemoryStorage implements SnapshotStorage {
  snapshot: Snapshot | null = null;

  /**
   *
   */
  load(): Promise<Snapshot | null> {
    return Promise.resolve(this.snapshot);
  }

  /**
   *
   */
  save(snapshot: Snapshot): Promise<void> {
    this.snapshot = snapshot;
    return Promise.resolve();
  }

  /**
   *
   */
  clear(): Promise<void> {
    this.snapshot = null;
    return Promise.resolve();
  }
}

/** Timers that run only when the test says so. */
export class ManualTimers implements Timers {
  readonly scheduled = new Map<number, { callback: () => void; ms: number }>();
  #next = 0;

  /**
   *
   */
  setTimeout(callback: () => void, ms: number): unknown {
    this.#next++;
    this.scheduled.set(this.#next, { callback, ms });
    return this.#next;
  }

  /**
   *
   */
  clearTimeout(handle: unknown): void {
    if (typeof handle === "number") {
      this.scheduled.delete(handle);
    }
  }

  /** The delays of every scheduled callback. */
  delays(): number[] {
    return [...this.scheduled.values()].map((entry) => entry.ms);
  }

  /** Run every scheduled callback once. */
  runAll(): void {
    const entries = [...this.scheduled.entries()];
    this.scheduled.clear();
    for (const [, entry] of entries) {
      entry.callback();
    }
  }
}

/** Sequential ids: id1, id2, … */
export function idSource(prefix = "id"): () => string {
  let count = 0;
  return () => {
    count++;
    return `${prefix}${String(count)}`;
  };
}
