/** @file The local-first sync engine: apply commands instantly, queue them, and reconcile with the server (P3, P4). */

import {
  applyCommand,
  checkAccess,
  CommandError,
  emptyState,
  ENTITY_KINDS,
  inverseOf,
  signCommand,
  withChange,
  type Change,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import {
  OfflineError,
  ServerError,
  type ChangeSet,
  type SnapshotStorage,
  type Timers,
  type Transport,
} from "./ports.js";

/** What the sync indicator shows. */
export type SyncState =
  "synced" | "queued" | "syncing" | "offline" | "signedOut" | "error";

/** The engine's sync status. */
export interface SyncStatus {
  readonly state: SyncState;
  readonly queued: number;
  /** The reason for `offline` or `error`. */
  readonly message: string | null;
}

/** The most commands the server takes at once. */
const MAX_BATCH = 500;
/** The most text to send at once: UTF-8 can triple it, and the server takes 2 MiB. */
const MAX_BATCH_CHARS = 600_000;

/** The commands at the front of the queue that fit in one request; always at least one. */
function firstBatch(queue: readonly Command[]): readonly Command[] {
  let size = 0;
  const end = queue.slice(0, MAX_BATCH).findIndex((command, index) => {
    size += JSON.stringify(command).length;
    return index > 0 && size > MAX_BATCH_CHARS;
  });
  return queue.slice(0, end === -1 ? MAX_BATCH : end);
}

/** One undoable action. */
interface UndoEntry {
  readonly label: string;
  readonly inverse: readonly Command[];
}

/** The result of dispatching commands locally. */
export type DispatchResult =
  { readonly ok: true } | { readonly ok: false; readonly error: string };

/** Engine settings and collaborators. */
export interface EngineOptions {
  readonly userId: string;
  readonly transport: Transport;
  readonly storage: SnapshotStorage;
  readonly newId: () => string;
  readonly timers?: Timers;
  /** Called with the reason when the server rejects a queued command. */
  readonly onRejected?: (message: string) => void;
}

const MAX_UNDO = 50;
const RETRY_MS = [1_000, 2_000, 5_000, 15_000, 30_000];

/** Apply server changes to a state. */
function applyChanges(
  state: WorkspaceState,
  changes: readonly Change[],
): WorkspaceState {
  return changes.reduce(withChange, state);
}

/** Every entity in a state, as changes, for saving a snapshot. */
function toChanges(state: WorkspaceState): Change[] {
  return ENTITY_KINDS.flatMap((kind) =>
    [...state[kind].values()].map(
      (entity) => ({ kind, id: entity.id, entity }) as Change,
    ),
  );
}

/** Owns the local copy of one user's workspace. */
export class SyncEngine {
  readonly #options: EngineOptions;
  readonly #timers: Timers;
  readonly #listeners = new Set<() => void>();
  #base: WorkspaceState;
  #view: WorkspaceState;
  #rev = 0;
  #pending: Command[] = [];
  #undo: UndoEntry[] = [];
  #status: SyncStatus = { state: "syncing", queued: 0, message: null };
  #inFlight: Promise<void> | null = null;
  #retryHandle: unknown = null;
  #failures = 0;
  #loaded = false;

  constructor(options: EngineOptions) {
    this.#options = options;
    this.#base = emptyState(options.userId);
    this.#view = this.#base;
    this.#timers = options.timers ?? {
      setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
      clearTimeout: (handle) => {
        globalThis.clearTimeout(handle as number);
      },
    };
  }

  /** The workspace as the user sees it: server state plus queued local commands. */
  get state(): WorkspaceState {
    return this.#view;
  }

  /** The current sync status. */
  get status(): SyncStatus {
    return this.#status;
  }

  /** True once the first local or server state is available. */
  get loaded(): boolean {
    return this.#loaded;
  }

  /** The label of the action `undo` would reverse, or null. */
  get undoLabel(): string | null {
    return this.#undo.at(-1)?.label ?? null;
  }

  /** Listen for any change to state or status; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Notify listeners. */
  #emit(): void {
    this.#listeners.forEach((listener) => {
      listener();
    });
  }

  /** Load the saved snapshot for this user, then sync with the server. */
  async start(): Promise<void> {
    const snapshot = await this.#options.storage.load();
    if (snapshot?.userId === this.#options.userId) {
      this.#base = applyChanges(
        emptyState(this.#options.userId),
        snapshot.changes,
      );
      this.#rev = snapshot.rev;
      this.#pending = [...snapshot.pending];
      this.#rebuild();
      this.#loaded = true;
      this.#emit();
    }
    await this.sync();
  }

  /**
   * Apply commands locally and queue them for the server.
   * @returns An error when a command is invalid; nothing is applied or queued then.
   */
  dispatch(commands: readonly Command[], label: string | null): DispatchResult {
    const { userId } = this.#options;
    const before = this.#view;
    let state = before;
    const changes: Change[] = [];
    const authored: Command[] = [];
    try {
      for (const unsigned of commands) {
        const command = signCommand(state, unsigned, userId);
        const result = applyCommand(state, command);
        checkAccess(state, result.state, result.changes, userId);
        authored.push(command);
        state = result.state;
        changes.push(...result.changes);
      }
    } catch (error: unknown) {
      if (error instanceof CommandError) {
        return { ok: false, error: error.message };
      }
      throw error;
    }
    if (label !== null) {
      this.#undo = [
        ...this.#undo,
        { label, inverse: inverseOf(before, changes, this.#options.newId) },
      ].slice(-MAX_UNDO);
    }
    this.#view = state;
    this.#pending = [...this.#pending, ...authored];
    this.#setStatus("queued", null);
    void this.#save();
    this.#schedule(0);
    return { ok: true };
  }

  /** Reverse the most recent undoable action; returns its label, or null when there is nothing to undo. */
  undo(): string | null {
    const entry = this.#undo.at(-1);
    if (entry === undefined) {
      return null;
    }
    this.#undo = this.#undo.slice(0, -1);
    const result = this.dispatch(entry.inverse, null);
    return result.ok ? entry.label : null;
  }

  /** Push queued commands and pull new changes. Concurrent calls share one run. */
  sync(): Promise<void> {
    this.#inFlight ??= this.#run().finally(() => {
      this.#inFlight = null;
    });
    return this.#inFlight;
  }

  /** Stop retrying; used when the user signs out. */
  stop(): void {
    if (this.#retryHandle !== null) {
      this.#timers.clearTimeout(this.#retryHandle);
      this.#retryHandle = null;
    }
    this.#listeners.clear();
  }

  /** One push-then-pull cycle with error handling. */
  async #run(): Promise<void> {
    this.#setStatus("syncing", null);
    try {
      while (this.#pending.length > 0) {
        await this.#push();
      }
      this.#receive(await this.#options.transport.changes(this.#rev));
      this.#failures = 0;
      this.#loaded = true;
      this.#setStatus(this.#pending.length > 0 ? "queued" : "synced", null);
      if (this.#pending.length > 0) {
        this.#schedule(0);
      }
    } catch (error: unknown) {
      this.#handleFailure(error);
    }
    void this.#save();
  }

  /** Send the oldest queued commands, as many as one request may hold. */
  async #push(): Promise<void> {
    const sent = firstBatch(this.#pending);
    const result = await this.#options.transport.send(sent, this.#rev);
    const sentIds = new Set(sent.map((command) => command.id));
    this.#pending = this.#pending.filter((command) => !sentIds.has(command.id));
    for (const outcome of result.results) {
      if (outcome.status === "rejected") {
        this.#options.onRejected?.(
          outcome.error ?? "The server rejected a change",
        );
      }
    }
    this.#receive(result);
  }

  /** Apply a change set from the server and rebuild the view. */
  #receive(changeSet: ChangeSet): void {
    const base = changeSet.reset
      ? emptyState(this.#options.userId)
      : this.#base;
    this.#base = applyChanges(base, changeSet.changes);
    this.#rev = changeSet.rev;
    this.#rebuild();
  }

  /** Recompute the view by replaying queued commands on the server state, dropping ones that no longer apply. */
  #rebuild(): void {
    let state = this.#base;
    const kept: Command[] = [];
    for (const command of this.#pending) {
      try {
        state = applyCommand(state, command).state;
        kept.push(command);
      } catch (error: unknown) {
        if (!(error instanceof CommandError)) {
          throw error;
        }
        this.#options.onRejected?.(error.message);
      }
    }
    this.#pending = kept;
    this.#view = state;
  }

  /** Record a failed cycle and schedule a retry. */
  #handleFailure(error: unknown): void {
    if (error instanceof ServerError && error.status === 401) {
      this.#setStatus("signedOut", "Sign in again to keep syncing");
      return;
    }
    const message =
      error instanceof OfflineError
        ? "Can't reach the server; changes are saved on this device"
        : error instanceof Error
          ? error.message
          : String(error);
    this.#setStatus(
      error instanceof OfflineError ? "offline" : "error",
      message,
    );
    const delay =
      RETRY_MS[Math.min(this.#failures, RETRY_MS.length - 1)] ?? 30_000;
    this.#failures++;
    this.#schedule(delay);
  }

  /** Schedule a sync after `ms`, replacing any scheduled one. */
  #schedule(ms: number): void {
    if (this.#retryHandle !== null) {
      this.#timers.clearTimeout(this.#retryHandle);
    }
    this.#retryHandle = this.#timers.setTimeout(() => {
      this.#retryHandle = null;
      void this.sync();
    }, ms);
  }

  /** Update the status and notify. */
  #setStatus(state: SyncState, message: string | null): void {
    this.#status = { state, queued: this.#pending.length, message };
    this.#emit();
  }

  /** Save the snapshot on the device. */
  async #save(): Promise<void> {
    await this.#options.storage.save({
      userId: this.#options.userId,
      rev: this.#rev,
      changes: toChanges(this.#base),
      pending: this.#pending,
    });
  }
}
