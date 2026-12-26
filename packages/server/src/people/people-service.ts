/** @file The people on this server: who they are, inviting more, and removing one. */

import type { FileService } from "../files/index.ts";
import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import { Secrets } from "../shared/secret.ts";
import type { SharingService } from "../sharing/index.ts";
import type { SqliteStore } from "../store/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";

/** One person with an account. */
export interface Person {
  readonly id: string;
  readonly name: string;
  /** The owner set the server up, and is the only one who can invite and remove people. */
  readonly owner: boolean;
  /** Whether they sign in with a code too, which only the owner is told. */
  readonly twoStep?: boolean;
}

/** What `PeopleService` works with. */
export interface PeopleServiceDependencies {
  readonly store: SqliteStore;
  readonly workspace: WorkspaceService;
  readonly files: FileService;
  readonly sharing: SharingService;
  readonly clock: Clock;
}

/** Lists, invites, and removes people. */
export class PeopleService {
  /** How long an invite can be used. */
  static readonly #inviteMs = 7 * 24 * 60 * 60 * 1000;

  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #files: FileService;
  readonly #sharing: SharingService;
  readonly #clock: Clock;

  constructor({
    store,
    workspace,
    files,
    sharing,
    clock,
  }: PeopleServiceDependencies) {
    this.#store = store;
    this.#workspace = workspace;
    this.#files = files;
    this.#sharing = sharing;
    this.#clock = clock;
  }

  /** Everyone with an account, in the order they joined. */
  list(userId: string): Person[] {
    const isOwner = this.#store.users.find({ id: userId })?.owner === true;
    return this.#store.users.all().map(({ id, name, owner }) => ({
      id,
      name,
      owner,
      ...(isOwner
        ? { twoStep: this.#store.twoStep.find(id)?.enabled === true }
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
    const token = Secrets.create();
    this.#store.invites.deleteExpired(now.toISOString());
    this.#store.invites.insert(
      Secrets.hash(token),
      new Date(now.getTime() + PeopleService.#inviteMs).toISOString(),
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
    if (this.#store.users.find({ id: personId }) === null) {
      throw new HttpError(404, "notFound", "No such person");
    }
    this.#sharing.removeUser(personId);
    const inUse = this.#workspace.attachments.idsInUse(personId);
    await this.#files.removeAll(personId, inUse, userId);
    this.#store.users.delete(personId);
    this.#store.activity.deleteOrphaned();
    this.#workspace.forget(personId);
  }

  /** Throw unless the user is the owner. */
  #requireOwner(userId: string): void {
    if (this.#store.users.find({ id: userId })?.owner !== true) {
      throw new HttpError(
        403,
        "forbidden",
        "Only the owner can invite or remove people",
      );
    }
  }
}
