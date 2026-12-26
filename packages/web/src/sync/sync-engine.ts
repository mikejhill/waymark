/** @file The local-first sync engine: apply commands instantly, queue them, and reconcile with the server (P3, P4). */

import {
  CommandRunner,
  AccessCheck,
  CommandError,
  Commands,
  Undoing,
  WorkspaceStates,
  ENTITY_KINDS,
  CommandSigner,
  type Change,
  type Command,
  type Done,
  type WorkspaceState,
} from "@waymark/sync";

import {
  lostChange,
  unreadableChange,
  type LostChange,
} from "./lost-change.ts";
import {
  OfflineError,
  ServerError,
  type ChangeSet,
  type Seen,
  type SnapshotStorage,
  type Timers,
  type Transport,
} from "./ports.ts";

/** What the sync indicator shows. */
export type SyncState =
  "synced" | "queued" | "syncing" | "offline" | "signedOut" | "error";

/** The engine's sync status. */
export interface SyncStatus {
  readonly state: SyncState;
  readonly queued: number;
  /** The reason for `offline` or `error`. */
  readonly message: string | null;
  /** Whether changes that wait are on this device; until they are, closing the page loses them. */
  readonly kept: "yes" | "saving" | "no";
  /** Changes that could not be kept, until the user has seen them. */
  readonly lost: readonly LostChange[];
}

/** What became of an undo. */
export type UndoResult =
  | { readonly kind: "nothing" }
  | { readonly kind: "undone"; readonly label: string }
  | {
      readonly kind: "failed";
      readonly label: string;
      readonly reason: string;
    };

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
  readonly done: Done;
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
  readonly now?: () => Date;
}

/** No lost changes. */
const NONE: readonly LostChange[] = [];
const MAX_UNDO = 50;
const RETRY_MS = [1_000, 2_000, 5_000, 15_000, 30_000];

/** Apply server changes to a state. */
function applyChanges(
  state: WorkspaceState,
  changes: readonly Change[],
): WorkspaceState {
  return changes.reduce(
    (state, other) => WorkspaceStates.withChange(state, other),
    state,
  );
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
  #seen: Seen = { rev: 0, epoch: undefined };
  #pending: Command[] = [];
  #undo: UndoEntry[] = [];
  #status: SyncStatus = {
    state: "syncing",
    queued: 0,
    message: null,
    kept: "yes",
    lost: [],
  };
  /** Commands that no longer wait, but are still on the device. */
  #settled: string[] = [];
  #lost: readonly LostChange[] = NONE;
  /** Queued commands that are not on the device yet, and whether they are on their way there. */
  #unkept: readonly Command[] = [];
  #keeping = false;
  /** False while the device does not keep queued commands. */
  #kept = true;
  /** True once the server has said what it has; until then a command that does not fit may yet. */
  #confirmed = false;
  /** The revision the device has, so that an unchanged one is not written again. */
  #savedAs = "";
  #stopped = false;
  #loading: Promise<void> | null = null;
  #inFlight: Promise<void> | null = null;
  #retryHandle: unknown = null;
  #failures = 0;
  #loaded = false;

  constructor(options: EngineOptions) {
    this.#options = options;
    this.#base = WorkspaceStates.empty(options.userId);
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

  /** Load what this device has for the user, then sync with the server. */
  async start(): Promise<void> {
    this.#stopped = false;
    this.#loading ??= this.#load();
    await this.#loading;
    await this.sync();
  }

  /** Show what this device has: the server's data as it was, and the changes still waiting. */
  async #load(): Promise<void> {
    const { storage, userId } = this.#options;
    const saved = await storage.load(userId);
    if (saved === null) {
      return;
    }
    this.#lost = saved.lost;
    // Changes made while this was read come after the ones that were waiting.
    this.#pending = [...this.#readable(saved.pending), ...this.#pending];
    if (saved.rev > 0) {
      this.#base = applyChanges(WorkspaceStates.empty(userId), saved.changes);
      this.#seen = { rev: saved.rev, epoch: saved.epoch };
      this.#rebuild();
      this.#loaded = true;
    }
    this.#setStatus(this.#status.state, this.#status.message);
  }

  /**
   * Apply commands locally and queue them for the server.
   * @returns An error when a command is invalid; nothing is applied or queued then.
   */
  dispatch(commands: readonly Command[], label: string | null): DispatchResult {
    const { userId } = this.#options;
    if (this.#stopped) {
      return { ok: false, error: "Not saved: you are signing out" };
    }
    const before = this.#view;
    let state = before;
    const changes: Change[] = [];
    const authored: Command[] = [];
    try {
      for (const unsigned of commands) {
        const decoded = Commands.decode(
          new CommandSigner(state, userId).sign(unsigned),
        );
        if (!decoded.ok) {
          return { ok: false, error: `Not saved: ${decoded.error}` };
        }
        const { command } = decoded;
        const result = CommandRunner.applyTo(state, command);
        new AccessCheck(state, userId).check(result.state, result.changes);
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
        { label, done: Undoing.stepsOf(before, changes) },
      ].slice(-MAX_UNDO);
    }
    this.#view = state;
    this.#pending = [...this.#pending, ...authored];
    this.#setStatus("queued", null);
    this.#unkept = [...this.#unkept, ...authored];
    void this.#keep();
    this.#schedule(0);
    return { ok: true };
  }

  /** Take back the most recent undoable action, except for what changed again since. */
  undo(): UndoResult {
    const entry = this.#undo.at(-1);
    if (entry === undefined) {
      return { kind: "nothing" };
    }
    const { label } = entry;
    this.#undo = this.#undo.slice(0, -1);
    const reason = this.#takeBack(entry.done);
    return reason === null
      ? { kind: "undone", label }
      : { kind: "failed", label, reason };
  }

  /** Undo what was done; returns why not, or null when it is undone. */
  #takeBack(done: Done): string | null {
    const { now, newId } = this.#options;
    try {
      const commands = Undoing.commandsFor(this.#view, done, {
        now: now?.() ?? new Date(),
        newId,
      });
      if (commands.length === 0) {
        return "it has changed since";
      }
      const result = this.dispatch(commands, null);
      return result.ok ? null : result.error;
    } catch (error: unknown) {
      if (error instanceof CommandError) {
        return error.message;
      }
      throw error;
    }
  }

  /** Forget the changes that could not be kept, once the user has seen them. */
  dismissLost(): void {
    const { storage, userId } = this.#options;
    const seen = this.#lost.map(({ id }) => id);
    this.#lost = NONE;
    // At worst they are shown once more.
    storage.forget(userId, seen).catch(() => undefined);
    this.#setStatus(this.#status.state, this.#status.message);
  }

  /** Push queued commands and pull new changes. Concurrent calls share one run. */
  sync(): Promise<void> {
    if (this.#stopped) {
      return Promise.resolve();
    }
    this.#inFlight ??= this.#run().finally(() => {
      this.#inFlight = null;
      if (this.#status.state === "queued" && this.#retryHandle === null) {
        // A change made during the last steps asked for a sync while this one was still running.
        this.#schedule(0);
      }
    });
    return this.#inFlight;
  }

  /** Stop until `start`: an answer still on its way changes nothing any more. */
  stop(): void {
    this.#stopped = true;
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
      if (this.#seen.epoch === undefined && this.#pending.length > 0) {
        // What this device has may be older than the server's data; look before changing it.
        this.#receive(await this.#options.transport.changes(this.#seen));
      }
      while (this.#pending.length > 0 && !this.#stopped) {
        await this.#push();
      }
      this.#receive(await this.#options.transport.changes(this.#seen));
      if (this.#stopped) {
        return;
      }
      this.#failures = 0;
      this.#loaded = true;
      this.#setStatus(this.#pending.length > 0 ? "queued" : "synced", null);
      if (this.#pending.length > 0) {
        this.#schedule(0);
      }
    } catch (error: unknown) {
      this.#handleFailure(error);
    }
    await this.#save();
  }

  /** Send the oldest queued commands, as many as one request may hold. */
  async #push(): Promise<void> {
    const sent = firstBatch(this.#pending);
    const result = await this.#options.transport.send(sent, this.#seen);
    if (this.#stopped) {
      return;
    }
    // After a backup was restored there are no results: the queue goes again, on top of it.
    const reasons = new Map(
      result.results
        .filter(({ status }) => status === "rejected")
        .map(({ id, error }) => [id, error ?? "The server refused it"]),
    );
    for (const command of sent) {
      const reason = reasons.get(command.id);
      if (reason !== undefined) {
        this.#lose(command, reason);
      }
    }
    this.#settle(result.results.map(({ id }) => id));
    this.#receive(result);
  }

  /** The queued commands that can still be sent; this version may refuse what an older one made. */
  #readable(commands: readonly Command[]): Command[] {
    return commands.filter((command) => {
      const decoded = Commands.decode(command);
      if (!decoded.ok) {
        this.#lost = [...this.#lost, unreadableChange(command, decoded.error)];
        this.#settle([command.id]);
      }
      return decoded.ok;
    });
  }

  /** Take commands off the queue, here and on the device. */
  #settle(ids: readonly string[]): void {
    const gone = new Set(ids);
    this.#settled.push(...ids);
    const stays = (command: Command): boolean => !gone.has(command.id);
    this.#pending = this.#pending.filter(stays);
    this.#unkept = this.#unkept.filter(stays);
  }

  /** Remember a change that could not be kept, so that the user hears of it. */
  #lose(command: Command, reason: string): void {
    this.#lost = [...this.#lost, lostChange(this.#view, command, reason)];
  }

  /** Apply a change set from the server and rebuild the view. */
  #receive(changeSet: ChangeSet): void {
    if (this.#stopped) {
      return;
    }
    const base = changeSet.reset
      ? WorkspaceStates.empty(this.#options.userId)
      : this.#base;
    if (
      this.#seen.epoch !== undefined &&
      this.#seen.epoch !== changeSet.epoch
    ) {
      // Undo would bring back what was there before the backup was restored.
      this.#undo = [];
    }
    this.#confirmed = true;
    this.#base = applyChanges(base, changeSet.changes);
    this.#seen = { rev: changeSet.rev, epoch: changeSet.epoch };
    this.#rebuild();
  }

  /** Recompute the view by replaying queued commands on the server state, dropping ones that no longer apply. */
  #rebuild(): void {
    let state = this.#base;
    for (const command of this.#pending) {
      try {
        state = CommandRunner.applyTo(state, command).state;
      } catch (error: unknown) {
        if (!(error instanceof CommandError)) {
          throw error;
        }
        if (this.#confirmed) {
          this.#lose(command, error.message);
          this.#settle([command.id]);
        }
      }
    }
    this.#view = state;
  }

  /** Record a failed cycle and schedule a retry. */
  #handleFailure(error: unknown): void {
    if (this.#stopped) {
      return;
    }
    if (error instanceof ServerError && error.status === 401) {
      this.#setStatus("signedOut", "Sign in again to keep syncing");
      return;
    }
    const message =
      error instanceof OfflineError
        ? this.#offlineMessage()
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

  /** What being offline means for the changes made here. */
  #offlineMessage(): string {
    return this.#kept
      ? "Can't reach the server; changes are saved on this device"
      : "Can't reach the server, and this browser did not save your changes; keep this page open";
  }

  /** Schedule a sync after `ms`, replacing any scheduled one. */
  #schedule(ms: number): void {
    if (this.#stopped) {
      return;
    }
    if (this.#retryHandle !== null) {
      this.#timers.clearTimeout(this.#retryHandle);
    }
    this.#retryHandle = this.#timers.setTimeout(() => {
      this.#retryHandle = null;
      void this.sync();
    }, ms);
  }

  /** Whether the changes that wait are on the device by now. */
  #keptNow(): SyncStatus["kept"] {
    if (this.#unkept.length === 0) {
      return "yes";
    }
    return this.#kept ? "saving" : "no";
  }

  /** Update the status and notify. */
  #setStatus(state: SyncState, message: string | null): void {
    this.#status = {
      state,
      queued: this.#pending.length,
      message,
      kept: this.#keptNow(),
      lost: this.#lost,
    };
    this.#emit();
  }

  /**
   * Keep the changes that are not on the device yet, in the order they were made. Ones that
   * could not be kept are tried again with every later change and every sync.
   */
  async #keep(): Promise<void> {
    if (this.#keeping) {
      return;
    }
    this.#keeping = true;
    const { storage, userId } = this.#options;
    try {
      while (this.#unkept.length > 0) {
        const batch = this.#unkept;
        await storage.enqueue(userId, batch);
        this.#unkept = this.#unkept.filter(
          (command) => !batch.includes(command),
        );
      }
      this.#kept = true;
    } catch {
      this.#kept = false;
    } finally {
      this.#keeping = false;
    }
    if (
      this.#status.state === "offline" &&
      this.#status.kept !== this.#keptNow()
    ) {
      this.#setStatus("offline", this.#offlineMessage());
    }
  }

  /**
   * Save the server's data on the device, if it changed. The commands it includes leave the
   * queue, and the ones that were lost are kept as such, all at once.
   */
  async #save(): Promise<void> {
    if (this.#stopped) {
      return;
    }
    await this.#keep();
    const { rev, epoch } = this.#seen;
    const stamp = `${String(rev)} ${epoch ?? ""}`;
    const settled = this.#settled;
    if (stamp === this.#savedAs && settled.length === 0) {
      return;
    }
    const lost = this.#lost.filter(({ id }) => settled.includes(id));
    this.#settled = [];
    const { storage, userId } = this.#options;
    try {
      await storage.save(
        { userId, rev, epoch, changes: toChanges(this.#base) },
        settled,
        lost,
      );
      this.#savedAs = stamp;
    } catch {
      // Sending a command twice does no harm, so these only wait for the next save.
      this.#settled.push(...settled);
    }
  }
}
