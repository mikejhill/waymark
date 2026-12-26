/** @file In-memory stand-ins for the server, device storage, and timers. */

import type { Project } from "@waymark/core";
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
  type SendResult,
  type LostChange,
  type Saved,
  type Snapshot,
  type SnapshotStorage,
  type SyncApi,
  type Timers,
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
export class FakeServer implements SyncApi {
  state: WorkspaceState = WorkspaceStates.withChange(WorkspaceStates.empty(), {
    kind: "project",
    id: INBOX.id,
    entity: INBOX,
  });
  log: { rev: number; change: Change }[] = [
    { rev: 1, change: { kind: "project", id: INBOX.id, entity: INBOX } },
  ];
  rev = 1;
  /** Names the run of revisions. */
  epoch = "e1";
  offline = false;
  signedOut = false;
  failure: Error | null = null;
  received: Command[] = [];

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

  /** Apply a command as if another device sent it. */
  apply(command: Command): void {
    const result = CommandRunner.applyTo(this.state, command);
    this.state = result.state;
    for (const change of result.changes) {
      this.rev++;
      this.log.push({ rev: this.rev, change });
    }
  }

  /** What happened since a revision, or everything after a restore. */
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

  /** Apply commands, and say what became of each. */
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

  /** Keep a callback for later. */
  setTimeout(callback: () => void, ms: number): unknown {
    this.#next++;
    this.scheduled.set(this.#next, { callback, ms });
    return this.#next;
  }

  /** Forget a callback. */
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

/** Ids that are the same in every run. */
export class TestIds {
  /** Sequential ids: id1, id2, … */
  static from(prefix = "id"): () => string {
    let count = 0;
    return () => {
      count++;
      return `${prefix}${String(count)}`;
    };
  }
}
