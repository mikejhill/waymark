/** @file The local-first sync engine: apply commands instantly, queue them, and reconcile with the server (P3, P4). */

import {
  CommandError,
  CommandRunner,
  Undoing,
  WorkspaceStates,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { Authoring, type DispatchResult } from "./authoring.ts";
import type { LostChange } from "./lost-change.ts";
import { Outbox, type Kept } from "./outbox.ts";
import {
  OfflineError,
  ServerError,
  type ChangeSet,
  type Seen,
  type SnapshotStorage,
  type SyncApi,
  type Timers,
} from "./ports.ts";
import { BrowserTimers, RetryTimer } from "./retry-timer.ts";
import { StateChanges } from "./state-changes.ts";
import { UndoStack, type UndoResult } from "./undo-stack.ts";

/** What the sync indicator shows. */
export type SyncState =
  "synced" | "queued" | "syncing" | "offline" | "signedOut" | "error";

/** The engine's sync status. */
export interface SyncStatus {
  readonly state: SyncState;
  readonly queued: number;
  /** The reason for `offline` or `error`. */
  readonly message: string | null;
  readonly kept: Kept;
  /** Changes that could not be kept, until the user has seen them. */
  readonly lost: readonly LostChange[];
}

/** Engine settings and collaborators. */
export interface EngineOptions {
  readonly userId: string;
  readonly server: SyncApi;
  readonly storage: SnapshotStorage;
  readonly newId: () => string;
  readonly timers?: Timers;
  readonly now?: () => Date;
  /**
   * How many times in a row the server may be out of reach before that is said; not one unless given.
   * With `Infinity`, as while nobody looks, such misses do not count towards it either.
   */
  readonly patience?: () => number;
}

/** Owns the local copy of one user's workspace. */
export class SyncEngine {
  readonly #options: EngineOptions;
  readonly #outbox: Outbox;
  readonly #authoring: Authoring;
  readonly #undo = new UndoStack();
  /** What was undone since the last action, each as the change that undoing it was. */
  readonly #redo = new UndoStack();
  readonly #retry: RetryTimer;
  readonly #listeners = new Set<() => void>();
  /** The server's data, and the same with the commands that wait on top. */
  #base: WorkspaceState;
  #view: WorkspaceState;
  #seen: Seen = { rev: 0, epoch: undefined };
  #status: SyncStatus = {
    state: "syncing",
    queued: 0,
    message: null,
    kept: "yes",
    lost: [],
  };
  /** True once the server has said what it has; until then a command that does not fit may yet. */
  #confirmed = false;
  #stopped = false;
  #loading: Promise<void> | null = null;
  #inFlight: Promise<void> | null = null;
  #loaded = false;
  /** How many times in a row the server was out of reach while that mattered. */
  #misses = 0;
  /** What went wrong in the last try, told or not; null when it worked or someone has to sign in. */
  #trouble: { readonly state: SyncState; readonly message: string } | null =
    null;

  constructor(options: EngineOptions) {
    this.#options = options;
    this.#outbox = new Outbox(options.storage, options.userId);
    this.#authoring = new Authoring(options.userId);
    this.#base = WorkspaceStates.empty(options.userId);
    this.#view = this.#base;
    this.#retry = new RetryTimer(options.timers ?? new BrowserTimers(), () => {
      void this.sync();
    });
  }

  /** The workspace as the user sees it: server state plus queued local commands. */
  get state(): WorkspaceState {
    return this.#view;
  }

  /** The current sync status. */
  get status(): SyncStatus {
    return this.#status;
  }

  /** Whether it was stopped, and not started since. */
  get stopped(): boolean {
    return this.#stopped;
  }

  /** True once the first local or server state is available. */
  get loaded(): boolean {
    return this.#loaded;
  }

  /** The label of the action `undo` would reverse, or null. */
  get undoLabel(): string | null {
    return this.#undo.label;
  }

  /** Listen for any change to state or status; returns an unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Load what this device has for the user, then sync with the server. */
  async start(): Promise<void> {
    this.#stopped = false;
    this.#loading ??= this.#load();
    await this.#loading;
    await this.sync();
  }

  /**
   * Apply commands locally and queue them for the server. With a label they can be undone, and what
   * was undone before them cannot be redone anymore.
   * @returns An error when a command is invalid; nothing is applied or queued then.
   */
  dispatch(commands: readonly Command[], label: string | null): DispatchResult {
    const result = this.#apply(commands, label, this.#undo);
    if (result.ok && label !== null) {
      this.#redo.clear();
    }
    return result;
  }

  /** Apply commands and queue them, and remember under a label how to take them back. */
  #apply(
    commands: readonly Command[],
    label: string | null,
    memory: UndoStack,
  ): DispatchResult {
    if (this.#stopped) {
      return { ok: false, error: "Not saved: you are signing out" };
    }
    const before = this.#view;
    const authored = this.#authoring.author(before, commands);
    if (!authored.ok) {
      return authored;
    }
    if (label !== null) {
      memory.push(label, Undoing.stepsOf(before, authored.changes));
    }
    this.#view = authored.state;
    this.#outbox.add(authored.commands);
    this.#setStatus("queued", null);
    void this.#keep();
    this.#syncAgain();
    return { ok: true };
  }

  /** Take back the most recent undoable action, except for what changed again since. */
  undo(): UndoResult {
    return this.#takeBack(this.#undo, this.#redo);
  }

  /** Do again what was undone last, except for what changed since. It can be undone again. */
  redo(): UndoResult {
    return this.#takeBack(this.#redo, this.#undo);
  }

  /** Take back the last of what one memory holds, which the other then can take back. */
  #takeBack(from: UndoStack, to: UndoStack): UndoResult {
    const { now, newId } = this.#options;
    return from.takeBack(
      this.#view,
      { now: now?.() ?? new Date(), newId },
      (commands, label) => this.#apply(commands, label, to),
    );
  }

  /** Forget the changes that could not be kept, once the user has seen them. */
  dismissLost(): void {
    this.#outbox.dismissLost();
    this.#setStatus(this.#status.state, this.#status.message);
  }

  /** Push queued commands and pull new changes. Concurrent calls share one run. */
  sync(): Promise<void> {
    if (this.#stopped) {
      return Promise.resolve();
    }
    this.#inFlight ??= this.#run().finally(() => {
      this.#inFlight = null;
      if (this.#status.state === "queued" && !this.#retry.isSet) {
        // A change made during the last steps asked for a sync while this one was still running.
        this.#syncAgain();
      }
    });
    return this.#inFlight;
  }

  /** Sync now that someone is back: what was missed before says nothing about the connection there is. */
  resume(): Promise<void> {
    this.#misses = 0;
    this.#retry.succeeded();
    return this.sync();
  }

  /** Stop until `start`: an answer still on its way changes nothing any more, and nobody is told. */
  stop(): void {
    this.#stopped = true;
    this.#retry.clear();
  }

  /** Sync once more right away, unless this has stopped. */
  #syncAgain(): void {
    if (!this.#stopped) {
      this.#retry.set(0);
    }
  }

  /** Sync again after a while, unless whoever was just told of the failure has stopped this. */
  #tryLater(): void {
    if (!this.#stopped) {
      this.#retry.setAfterFailure();
    }
  }

  /** Show what this device has: the server's data as it was, and the changes still waiting. */
  async #load(): Promise<void> {
    const { storage, userId } = this.#options;
    const saved = await storage.load(userId);
    if (saved === null) {
      return;
    }
    this.#outbox.restore(saved);
    if (saved.rev > 0) {
      const { rev, epoch, changes } = saved;
      this.#base = StateChanges.into(WorkspaceStates.empty(userId), changes);
      this.#seen = { rev, epoch };
      this.#rebuild();
      this.#loaded = true;
    }
    this.#setStatus(this.#status.state, this.#status.message);
  }

  /** One push-then-pull cycle with error handling. */
  async #run(): Promise<void> {
    const { server } = this.#options;
    this.#setStatus("syncing", null);
    try {
      if (this.#seen.epoch === undefined && this.#outbox.waiting.length > 0) {
        // What this device has may be older than the server's data; look before changing it.
        this.#receive(await server.changes(this.#seen));
      }
      while (this.#outbox.waiting.length > 0 && !this.#stopped) {
        await this.#push();
      }
      this.#receive(await server.changes(this.#seen));
      if (this.#stopped) {
        return;
      }
      this.#retry.succeeded();
      this.#misses = 0;
      this.#trouble = null;
      this.#loaded = true;
      const isWaiting = this.#outbox.waiting.length > 0;
      this.#setStatus(isWaiting ? "queued" : "synced", null);
      if (isWaiting) {
        this.#syncAgain();
      }
    } catch (error: unknown) {
      this.#handleFailure(error);
    }
    await this.#save();
  }

  /** Send the oldest queued commands, as many as one request may hold. */
  async #push(): Promise<void> {
    const sent = this.#outbox.firstBatch();
    const result = await this.#options.server.send(sent, this.#seen);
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
        this.#outbox.lose(this.#view, command, reason);
      }
    }
    this.#outbox.settle(result.results.map(({ id }) => id));
    this.#receive(result);
  }

  /** Apply a change set from the server and rebuild the view. */
  #receive({ rev, epoch, reset, changes }: ChangeSet): void {
    if (this.#stopped) {
      return;
    }
    const base = reset
      ? WorkspaceStates.empty(this.#options.userId)
      : this.#base;
    if (this.#seen.epoch !== undefined && this.#seen.epoch !== epoch) {
      // Undo would bring back what was there before the backup was restored.
      this.#undo.clear();
      this.#redo.clear();
    }
    this.#confirmed = true;
    this.#base = StateChanges.into(base, changes);
    this.#seen = { rev, epoch };
    this.#rebuild();
  }

  /** Recompute the view by replaying queued commands on the server state, dropping ones that no longer apply. */
  #rebuild(): void {
    let state = this.#base;
    for (const command of this.#outbox.waiting) {
      try {
        state = CommandRunner.applyTo(state, command).state;
      } catch (error: unknown) {
        if (!(error instanceof CommandError)) {
          throw error;
        }
        if (this.#confirmed) {
          this.#outbox.lose(this.#view, command, error.message);
          this.#outbox.settle([command.id]);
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
      this.#trouble = null;
      this.#setStatus("signedOut", "Sign in again to keep syncing");
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    const isOut = SyncEngine.#isOutOfReach(error);
    this.#trouble = { state: isOut ? "offline" : "error", message };
    if (isOut) {
      this.#missed();
    } else {
      this.#setStatus("error", message);
    }
    this.#tryLater();
  }

  /** Whether the server was not there to answer: no connection, or what stands before it said so. */
  static #isOutOfReach(error: unknown): boolean {
    return (
      error instanceof OfflineError ||
      (error instanceof ServerError &&
        error.status >= 502 &&
        error.status <= 504)
    );
  }

  /** The server was out of reach. It is often back in a moment, as after the computer slept. */
  #missed(): void {
    const most = this.#options.patience?.() ?? 0;
    const isUnseen = most === Number.POSITIVE_INFINITY;
    // With nothing to show yet, whoever looks is told at once.
    const patience = this.#loaded || isUnseen ? most : 0;
    this.#misses = isUnseen ? 0 : this.#misses + 1;
    if (this.#misses > patience || this.#isAtRisk) {
      this.#setStatus("offline", null);
    }
  }

  /** Whether a change is nowhere but on this page, which is no matter for patience. */
  get #isAtRisk(): boolean {
    return this.#outbox.kept === "no" && this.#outbox.waiting.length > 0;
  }

  /** Update the status and notify. */
  #setStatus(asked: SyncState, text: string | null): void {
    const { waiting, kept, lost } = this.#outbox;
    // Another try does not take back that a change is only on this page.
    const trouble =
      this.#isAtRisk && (asked === "syncing" || asked === "queued")
        ? this.#trouble
        : null;
    const state = trouble?.state ?? asked;
    const message =
      state === "offline"
        ? this.#outbox.offlineMessage
        : (trouble?.message ?? text);
    this.#status = { state, queued: waiting.length, message, kept, lost };
    if (this.#stopped) {
      return;
    }
    this.#listeners.forEach((listener) => {
      listener();
    });
  }

  /** Keep what waits on the device, and say so when the trouble there is means something else since. */
  async #keep(): Promise<void> {
    const isKnown = await this.#outbox.keep();
    const { state, message, kept } = this.#status;
    if (isKnown && this.#trouble !== null && kept !== this.#outbox.kept) {
      this.#setStatus(state, message);
    }
  }

  /** Save what waits, and then the server's data, on the device. */
  async #save(): Promise<void> {
    if (this.#stopped) {
      return;
    }
    await this.#keep();
    await this.#outbox.save(this.#seen, () => StateChanges.all(this.#base));
  }
}
