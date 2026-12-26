/** @file In-memory stand-ins for the server, device storage, and timers. */

import type { Attachment, Project } from "@waymark/core";
import {
  CommandRunner,
  CommandError,
  WorkspaceStates,
  type Change,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import {
  OfflineError,
  ServerError,
  type ChangeSet,
  type Seen,
  type PushRegistration,
  type SecurityReport,
  type TwoStepSetup,
  type SendResult,
  type NewSession,
  type SessionInfo,
  type Person,
  type LostChange,
  type Saved,
  type Snapshot,
  type SnapshotStorage,
  type Timers,
  type Transport,
  type BackupReport,
  type ImportSummary,
} from "../src/sync/index.ts";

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
      unread: [],
    });
  }

  /** No backups. */
  backups(): Promise<BackupReport> {
    return Promise.resolve({
      dir: "",
      keep: 0,
      backups: [],
      missing: 0,
      problem: null,
    });
  }

  /** No backups. */
  makeBackup(): Promise<BackupReport> {
    return this.backups();
  }

  state: WorkspaceState = WorkspaceStates.withChange(WorkspaceStates.empty(), {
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

  /** Start from a backup made when there was only the Inbox. */
  restoreFirst(): void {
    this.epoch = "e2";
    this.rev = 1;
    this.log = this.log.slice(0, 1);
    this.state = WorkspaceStates.withChange(WorkspaceStates.empty(), {
      kind: "project",
      id: INBOX.id,
      entity: INBOX,
    });
  }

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

  /** Names the run of revisions. */
  epoch = "e1";

  /** Apply a command as if another device sent it. */
  apply(command: Command): void {
    const result = CommandRunner.applyTo(this.state, command);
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
      resetsByEmail: false,
      user: { id: "u1", name: "Sam", owner: true },
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
  }

  /** Whether the session is still there. */
  isSignedIn(): Promise<boolean> {
    return Promise.resolve(!this.signedOut);
  }

  /** The device that asks, and nothing that happened. */
  security(): Promise<SecurityReport> {
    return Promise.resolve({
      twoStep: { on: false, codesLeft: 0 },
      recoveryEmail: { available: false, address: null },
      devices: [],
      events: [],
    });
  }

  /** Nobody forgets anything here. */
  askForReset(): Promise<void> {
    return Promise.resolve();
  }

  /** Every link is Sam's. */
  resetName(): Promise<string> {
    return Promise.resolve("Sam");
  }

  /** Any password will do. */
  resetPassword(): Promise<void> {
    return Promise.resolve();
  }

  /** One link is enough. */
  makeReset(): Promise<string> {
    return Promise.resolve("reset");
  }

  /** No mail server. */
  proposeRecoveryEmail(): Promise<void> {
    return Promise.resolve();
  }

  /** Any code is right. */
  acceptRecoveryEmail(): Promise<string> {
    return Promise.resolve("sam@example.com");
  }

  /** There is none. */
  removeRecoveryEmail(): Promise<void> {
    return Promise.resolve();
  }

  /** A secret that no app has. */
  startTwoStep(): Promise<TwoStepSetup> {
    return Promise.resolve({ secret: "AAAA", address: "otpauth://totp/x" });
  }

  /** Any code is right. */
  turnOnTwoStep(): Promise<readonly string[]> {
    return this.renewRecoveryCodes();
  }

  /** One code is enough. */
  renewRecoveryCodes(): Promise<readonly string[]> {
    return Promise.resolve(["AAAAA-BBBBB"]);
  }

  /** It was never on. */
  turnOffTwoStep(): Promise<void> {
    return Promise.resolve();
  }

  /** It was never on. */
  turnOffTwoStepFor(): Promise<void> {
    return Promise.resolve();
  }

  /** Any password is right. */
  confirmPassword(): Promise<void> {
    return Promise.resolve();
  }

  /** Nobody else is signed in. */
  changePassword(): Promise<number> {
    return Promise.resolve(0);
  }

  /** Nobody else is signed in. */
  endSession(): Promise<void> {
    return Promise.resolve();
  }

  /** Nobody else is signed in. */
  endOtherSessions(): Promise<number> {
    return Promise.resolve(0);
  }

  /** Remember a device again. */
  async pushRenew(registration: PushRegistration): Promise<boolean> {
    await this.pushSubscribe(registration);
    return true;
  }

  /** The session is always the same. */
  resume(): void {
    // Nothing to remember.
  }

  /**
   *
   */
  setup(name: string): Promise<NewSession> {
    return Promise.resolve({
      user: { id: "u1", name, owner: true },
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
  }

  /**
   *
   */
  signInWithCode(): Promise<NewSession> {
    return this.signIn("Mika");
  }

  /** Any name and password are right, and no code is needed. */
  signIn(name: string): Promise<NewSession> {
    return Promise.resolve({
      user: { id: "u1", name, owner: true },
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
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
  changes({ rev, epoch }: Seen): Promise<ChangeSet> {
    this.#check();
    const reset = rev === 0 || (epoch !== undefined && epoch !== this.epoch);
    const changes = this.log
      .filter((entry) => reset || entry.rev > rev)
      .map((entry) => entry.change);
    return Promise.resolve({
      rev: this.rev,
      epoch: this.epoch,
      reset,
      changes,
    });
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
  async send(commands: readonly Command[], seen: Seen): Promise<SendResult> {
    this.#check();
    if (seen.epoch !== undefined && seen.epoch !== this.epoch) {
      return { ...(await this.changes(seen)), results: [] };
    }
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
    return { ...(await this.changes(seen)), results };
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
  join(_token: string, name: string): Promise<NewSession> {
    return Promise.resolve({
      user: { id: "u2", name, owner: false },
      expiresAt: "2099-01-01T00:00:00.000Z",
    });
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
  readonly snapshots = new Map<string, Snapshot>();
  readonly queues = new Map<string, readonly Command[]>();
  readonly lost = new Map<string, readonly LostChange[]>();
  /** Set to make the browser keep nothing. */
  full = false;

  /** Fail when there is no room. */
  #check(): void {
    if (this.full) {
      throw new Error("QuotaExceededError");
    }
  }

  /** What an account has here. */
  load(userId: string): Promise<Saved | null> {
    const snapshot = this.snapshots.get(userId);
    const pending = this.queues.get(userId) ?? [];
    return Promise.resolve(
      snapshot === undefined && pending.length === 0
        ? null
        : {
            ...(snapshot ?? { userId, rev: 0, changes: [] }),
            pending,
            lost: this.lost.get(userId) ?? [],
          },
    );
  }

  /** Add to an account's queue. */
  async enqueue(userId: string, commands: readonly Command[]): Promise<void> {
    await Promise.resolve();
    this.#check();
    this.queues.set(userId, [...(this.queues.get(userId) ?? []), ...commands]);
  }

  /** Replace a snapshot, shorten the queue, and keep what was lost. */
  async save(
    snapshot: Snapshot,
    settled: readonly string[],
    lost: readonly LostChange[],
  ): Promise<void> {
    await Promise.resolve();
    this.#check();
    const { userId } = snapshot;
    this.snapshots.set(userId, snapshot);
    this.queues.set(
      userId,
      (this.queues.get(userId) ?? []).filter(({ id }) => !settled.includes(id)),
    );
    this.lost.set(userId, [...(this.lost.get(userId) ?? []), ...lost]);
  }

  /** Forget lost changes. */
  forget(userId: string, ids: readonly string[]): Promise<void> {
    this.lost.set(
      userId,
      (this.lost.get(userId) ?? []).filter(({ id }) => !ids.includes(id)),
    );
    return Promise.resolve();
  }

  /** Not used by the engine. */
  clear(): Promise<void> {
    return Promise.reject(new Error("The engine does not clear"));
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
