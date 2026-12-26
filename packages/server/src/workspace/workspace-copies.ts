/** @file Everyone's workspace as it is now, kept in memory and in the store. */

import {
  WorkspaceStates,
  type Change,
  type WorkspaceState,
} from "@waymark/sync";

import type { Clock } from "../shared/clock.ts";
import type { SqliteStore } from "../store/index.ts";
import { EntityRows } from "./entity-rows.ts";

/** Reads and writes the workspaces of all users. */
export class WorkspaceCopies {
  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #cache = new Map<string, WorkspaceState>();

  constructor(store: SqliteStore, clock: Clock) {
    this.#store = store;
    this.#clock = clock;
  }

  /** The current state of a user's workspace. */
  state(userId: string): WorkspaceState {
    const cached = this.#cache.get(userId);
    if (cached !== undefined) {
      return cached;
    }
    let state = WorkspaceStates.empty(userId);
    for (const row of this.#store.entities.live(userId)) {
      const change = EntityRows.decode(row);
      if (change !== null) {
        state = WorkspaceStates.withChange(state, change);
      }
    }
    this.#cache.set(userId, state);
    return state;
  }

  /** Write changes at the next revision; returns it. */
  write(userId: string, changes: readonly Change[]): number {
    const rev = (this.#store.users.find({ id: userId })?.rev ?? 0) + 1;
    const at = this.#clock.now().toISOString();
    let next = this.state(userId);
    for (const change of changes) {
      next = WorkspaceStates.withChange(next, change);
      const data =
        change.entity === null ? null : JSON.stringify(change.entity);
      this.#store.entities.put(
        userId,
        { kind: change.kind, id: change.id, rev, data },
        at,
      );
    }
    this.#store.users.setRev(userId, rev);
    this.#cache.set(userId, next);
    return rev;
  }

  /** Drop what is in memory about a user who was removed. */
  forget(userId: string): void {
    this.#cache.delete(userId);
  }

  /** Drop everything in memory, for example after a transaction that was not kept. */
  invalidate(): void {
    this.#cache.clear();
  }
}
