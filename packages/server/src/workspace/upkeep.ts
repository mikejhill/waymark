/** @file What goes by itself after a while. */

import { randomUUID } from "node:crypto";

import { Contents, ENTITY_KINDS, type Command } from "@waymark/sync";

import type { Clock } from "../shared/clock.ts";
import type { SqliteStore } from "../store/index.ts";
import type { CommandResult } from "./command-result.ts";
import type { Transactions } from "./transactions.ts";
import type { WorkspaceCopies } from "./workspace-copies.ts";

/** Applies a command without checking whether its user may give it. */
export type ApplyUnchecked = (
  userId: string,
  command: Command,
) => CommandResult;

/** What upkeep work with. */
export interface UpkeepDependencies {
  readonly store: SqliteStore;
  readonly clock: Clock;
  readonly copies: WorkspaceCopies;
  readonly transactions: Transactions;
  readonly apply: ApplyUnchecked;
}

/** Removes old trash, and forgets what devices were told long ago. */
export class Upkeep {
  /** How long the server remembers which changes it applied and what was removed for good. */
  static readonly #changeRetentionMs = 365 * 24 * 60 * 60 * 1000;
  /** Trash entries older than this are purged. */
  static readonly #trashRetentionMs = 30 * 24 * 60 * 60 * 1000;

  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #copies: WorkspaceCopies;
  readonly #transactions: Transactions;
  readonly #apply: ApplyUnchecked;

  constructor({
    store,
    clock,
    copies,
    transactions,
    apply,
  }: UpkeepDependencies) {
    this.#store = store;
    this.#clock = clock;
    this.#copies = copies;
    this.#transactions = transactions;
    this.#apply = apply;
  }

  /** Forget what devices were told over a year ago; returns how many records went. */
  forgetOldChanges(): number {
    const cutoff = this.#clock.now().getTime() - Upkeep.#changeRetentionMs;
    return this.#store.forgetBefore(new Date(cutoff).toISOString());
  }

  /** Purge entities that have been in the trash longer than the retention period; returns how many. */
  purgeExpiredTrash(): number {
    const cutoff = new Date(
      this.#clock.now().getTime() - Upkeep.#trashRetentionMs,
    ).toISOString();
    let purged = 0;
    for (const userId of this.#store.users.ids()) {
      const expired = [...ENTITY_KINDS]
        .filter((kind) => kind !== "member")
        .reverse()
        .flatMap((kind) =>
          [...this.#copies.state(userId)[kind].values()]
            .filter(
              (entity) =>
                entity.deletedAt !== null && entity.deletedAt < cutoff,
            )
            .map((entity) => ({ kind, id: entity.id })),
        );
      for (const { kind, id } of expired) {
        // Purging a parent also purges its dependents, so skip entries that are already gone,
        // and keep a parent whose dependents are still in use.
        const state = this.#copies.state(userId);
        if (state[kind].has(id) && !new Contents(state).holdsLive(kind, id)) {
          const command: Command = {
            id: randomUUID(),
            type: "purge",
            kind,
            entityId: id,
          };
          // Old trash goes whoever put it there, so no role is checked.
          const result = this.#transactions.run(() =>
            this.#apply(userId, command),
          );
          purged += result.status === "applied" ? 1 : 0;
        }
      }
    }
    return purged;
  }
}
