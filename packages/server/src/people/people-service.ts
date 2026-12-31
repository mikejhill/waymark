/** @file The people on this server: who they are, adding and inviting more, and removing one. */

import { randomUUID } from "node:crypto";

import { AccountNames } from "../auth/index.ts";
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
  /** Whether they were added ahead of time and have not come in yet. */
  readonly waiting: boolean;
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

/** Lists, adds, invites, and removes people. */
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
    return this.#store.users.all().map(({ id, name, owner, waiting }) => ({
      id,
      name,
      owner,
      waiting: waiting === true,
      ...(isOwner
        ? { twoStep: this.#store.twoStep.find(id)?.enabled === true }
        : {}),
    }));
  }

  /**
   * Add someone before they come in, so that projects can be shared with them and tasks given to
   * them. Nobody can open the account until they are invited, or Home Assistant signs them in.
   * @throws HttpError when the user is not the owner, or the name is taken or not acceptable.
   */
  add(userId: string, name: string): Person {
    this.#requireOwner(userId);
    const user = {
      id: randomUUID(),
      name: AccountNames.accept(name),
      owner: false,
      waiting: true,
    };
    this.#store.transaction(() => {
      if (
        this.#store.users
          .all()
          .some(({ name: taken }) => AccountNames.areSame(taken, user.name))
      ) {
        throw new HttpError(
          409,
          "conflict",
          `${user.name} is already on this server`,
        );
      }
      this.#store.users.insert({
        ...user,
        // No password fits this.
        passwordHash: "",
        createdAt: this.#clock.now().toISOString(),
        rev: 0,
      });
      this.#workspace.initialize(user.id);
    });
    return user;
  }

  /**
   * Say which Home Assistant user someone who has not come in yet is, instead of going by the name.
   * @throws HttpError when the user is not the owner, the person came in already, or the Home
   * Assistant user has an account.
   */
  tie(userId: string, personId: string, homeAssistantId: string): void {
    this.#requireOwner(userId);
    this.#requireWaiting(personId);
    if (!/^[\w-]{1,64}$/.test(homeAssistantId)) {
      throw new HttpError(
        400,
        "badRequest",
        "That is not a user ID from Home Assistant",
      );
    }
    this.#store.transaction(() => {
      const account = this.#store.homeAssistant.accountOf(homeAssistantId);
      const other =
        account === null || account === personId
          ? null
          : this.#store.users.find({ id: account });
      if (other !== null) {
        throw new HttpError(
          409,
          "conflict",
          `That Home Assistant user is ${other.name} here; remove ${other.name} first`,
        );
      }
      this.#store.homeAssistant.untie(personId);
      this.#store.homeAssistant.insert(homeAssistantId, personId);
    });
  }

  /**
   * Make an invite that lets one person create an account, or open the one that waits for them.
   * @returns The invite's secret, which cannot be read back later.
   * @throws HttpError when the user is not the owner, or the person named came in already.
   */
  invite(userId: string, personId: string | null = null): string {
    this.#requireOwner(userId);
    if (personId !== null) {
      this.#requireWaiting(personId);
      // The one before may have gone to the wrong place.
      this.#store.invites.deleteFor(personId);
    }
    const now = this.#clock.now();
    const token = Secrets.create();
    this.#store.invites.deleteExpired(now.toISOString());
    this.#store.invites.insert(
      Secrets.hash(token),
      new Date(now.getTime() + PeopleService.#inviteMs).toISOString(),
      personId,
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

  /** Throw unless someone was added ahead of time and has not come in yet. */
  #requireWaiting(personId: string): void {
    const person = this.#store.users.find({ id: personId });
    if (person === null) {
      throw new HttpError(404, "notFound", "No such person");
    }
    if (person.waiting !== true) {
      throw new HttpError(
        409,
        "conflict",
        `${person.name} has already opened Waymark`,
      );
    }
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
