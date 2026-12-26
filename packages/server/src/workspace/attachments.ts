/** @file Which files the comments of a workspace point at. */

import type { SqliteStore } from "../store/index.ts";
import type { WorkspaceCopies } from "./workspace-copies.ts";

/** Finds the files that comments point at. */
export class Attachments {
  readonly #store: SqliteStore;
  readonly #copies: WorkspaceCopies;

  constructor(store: SqliteStore, copies: WorkspaceCopies) {
    this.#store = store;
    this.#copies = copies;
  }

  /** Ids of the files a user's comments point at, trashed comments included. */
  idsOf(userId: string): ReadonlySet<string> {
    return new Set(
      [...this.#copies.state(userId).comment.values()].flatMap((comment) =>
        comment.attachments.map((attachment) => attachment.id),
      ),
    );
  }

  /** Ids of the files anyone's comments point at, leaving out one user's when they are being removed. */
  idsInUse(exceptUserId?: string): ReadonlySet<string> {
    return new Set(
      this.#store.users
        .ids()
        .filter((userId) => userId !== exceptUserId)
        .flatMap((userId) => [...this.idsOf(userId)]),
    );
  }
}
