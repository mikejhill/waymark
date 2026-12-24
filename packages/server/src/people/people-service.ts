/** @file The people on this server: who they are, inviting more, and removing one. */

import type { FileService } from "../files/index.js";
import type { Clock } from "../shared/clock.js";
import { HttpError } from "../shared/errors.js";
import { hashSecret, newSecret } from "../shared/secret.js";
import type { SharingService } from "../sharing/index.js";
import type { SqliteStore } from "../store/index.js";
import type { WorkspaceService } from "../workspace/index.js";

/** How long an invite can be used. */
const INVITE_MS = 7 * 24 * 60 * 60 * 1000;

/** One person with an account. */
export interface Person {
  readonly id: string;
  readonly name: string;
  /** The owner set the server up, and is the only one who can invite and remove people. */
  readonly owner: boolean;
  /** Whether they sign in with a code too, which only the owner is told. */
  readonly twoStep?: boolean;
}

/** Lists, invites, and removes people. */
export class PeopleService {
  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #files: FileService;
  readonly #sharing: SharingService;
  readonly #clock: Clock;

  constructor(
    store: SqliteStore,
    workspace: WorkspaceService,
    files: FileService,
    sharing: SharingService,
    clock: Clock,
  ) {
    this.#store = store;
    this.#workspace = workspace;
    this.#files = files;
    this.#sharing = sharing;
    this.#clock = clock;
  }

  /** Everyone with an account, in the order they joined. */
  list(userId: string): Person[] {
    const isOwner = this.#store.findUser({ id: userId })?.owner === true;
    return this.#store.users().map(({ id, name, owner }) => ({
      id,
      name,
      owner,
      ...(isOwner
        ? { twoStep: this.#store.findTwoStep(id)?.enabled === true }
        : {}),
    }));
  }

  /**
   * Make an invite that lets one person create an account.
   * @returns The invite's secret, which cannot be read back later.
   * @throws HttpError when the user is not the owner.
   */
  invite(userId: string): string {
    this.#requireOwner(userId);
    const now = this.#clock.now();
    const token = newSecret();
    this.#store.deleteExpiredInvites(now.toISOString());
    this.#store.insertInvite(
      hashSecret(token),
      new Date(now.getTime() + INVITE_MS).toISOString(),
    );
    return token;
  }

  /**
   * Remove a person with everything in their account. Shared projects stay with the others.
   * @throws HttpError when the user is not the owner, or names themselves or nobody.
   */
  async remove(userId: string, personId: string): Promise<void> {
    this.#requireOwner(userId);
    if (personId === userId) {
      throw new HttpError(400, "badRequest", "The owner cannot be removed");
    }
    if (this.#store.findUser({ id: personId }) === null) {
      throw new HttpError(404, "notFound", "No such person");
    }
    this.#sharing.removeUser(personId);
    const inUse = this.#workspace.filesInUse(personId);
    await this.#files.removeAll(personId, inUse, userId);
    this.#store.deleteUser(personId);
    this.#store.deleteOrphanedActivity();
    this.#workspace.forget(personId);
  }

  /** Throw unless the user is the owner. */
  #requireOwner(userId: string): void {
    if (this.#store.findUser({ id: userId })?.owner !== true) {
      throw new HttpError(
        403,
        "forbidden",
        "Only the owner can invite or remove people",
      );
    }
  }
}
