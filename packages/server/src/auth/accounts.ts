/** @file New accounts: the owner's, and those of people who were invited. */

import { randomUUID } from "node:crypto";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import { Secrets } from "../shared/secret.ts";
import type { SqliteStore, UserRecord } from "../store/index.ts";
import { PasswordRules } from "./password-rules.ts";
import type { PasswordHasher } from "./password.ts";
import type { Place } from "./place.ts";
import type { SessionStarts } from "./session-starts.ts";
import type { NewSession } from "./signed-in.ts";
import type { UserInitializer } from "./user-initializer.ts";

/** What accounts work with. */
export interface AccountsDependencies {
  readonly store: SqliteStore;
  readonly clock: Clock;
  readonly passwords: PasswordHasher;
  readonly starts: SessionStarts;
  readonly initialize: UserInitializer;
}

/** Makes accounts. */
export class Accounts {
  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #passwords: PasswordHasher;
  readonly #starts: SessionStarts;
  readonly #initialize: UserInitializer;

  constructor({
    store,
    clock,
    passwords,
    starts,
    initialize,
  }: AccountsDependencies) {
    this.#store = store;
    this.#clock = clock;
    this.#passwords = passwords;
    this.#starts = starts;
    this.#initialize = initialize;
  }

  /** True until the first user (the owner) exists. */
  setupRequired(): boolean {
    return this.#store.users.count() === 0;
  }

  /**
   * Create the owner account and sign in. Only allowed while no user exists.
   * @throws HttpError when setup is already done or the details are not acceptable.
   */
  async setup(
    name: string,
    password: string,
    place: Place,
  ): Promise<NewSession> {
    // Checked before the slow password hash, and again when the account is made.
    this.#requireSetup();
    const user = await this.#newUser(name, password, true);
    return this.#starts.begin(user, place, "accountMade", {
      before: () => {
        this.#requireSetup();
        this.#store.users.insert(user);
        this.#initialize(user.id);
      },
    });
  }

  /** Throw unless the server still has no account. */
  #requireSetup(): void {
    if (!this.setupRequired()) {
      throw new HttpError(
        409,
        "conflict",
        "This server already has an owner; sign in instead",
      );
    }
  }

  /**
   * Create an account with an invite, which is then used up, and sign in.
   * @throws HttpError when the invite is not valid, the name is taken, or the details are not acceptable.
   */
  async join(
    invite: string,
    name: string,
    password: string,
    place: Place,
  ): Promise<NewSession> {
    const hash = Secrets.hash(invite);
    // Checked before the slow password hash, and again when the invite is used.
    this.#requireInvite(hash);
    const user = await this.#newUser(name, password, false);
    return this.#starts.begin(user, place, "accountMade", {
      before: () => {
        this.#requireInvite(hash);
        if (this.#store.users.find({ name: user.name }) !== null) {
          throw new HttpError(
            409,
            "conflict",
            "Someone here already has that name; choose another",
          );
        }
        this.#store.invites.delete(hash);
        this.#store.users.insert(user);
        this.#initialize(user.id);
      },
    });
  }

  /** Throw unless the invite can be used now. */
  #requireInvite(hash: string): void {
    if (!this.#store.invites.has(hash, this.#clock.now().toISOString())) {
      throw new HttpError(
        403,
        "forbidden",
        "This invite was used or has expired; ask for a new one",
      );
    }
  }

  /** Check a new account's details and build its record. */
  async #newUser(
    name: string,
    password: string,
    owner: boolean,
  ): Promise<UserRecord> {
    const trimmed = name.trim();
    if (trimmed === "" || trimmed.length > 60) {
      throw new HttpError(
        400,
        "badRequest",
        "Enter a name of 1 to 60 characters",
      );
    }
    PasswordRules.require(password, trimmed);
    return {
      id: randomUUID(),
      name: trimmed,
      passwordHash: await this.#passwords.hash(password),
      createdAt: this.#clock.now().toISOString(),
      rev: 0,
      owner,
    };
  }
}
