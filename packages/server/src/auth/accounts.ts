/** @file New accounts: the owner's, and those of people who were invited. */

import { randomUUID } from "node:crypto";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import { Secrets } from "../shared/secret.ts";
import type { SqliteStore, UserRecord } from "../store/index.ts";
import { AccountNames } from "./account-names.ts";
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
   * Create an account with an invite, which is then used up, and sign in. An invite to an account
   * that waits for its person opens that one, which keeps the name it has.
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
    const waiting = this.#invited(hash);
    if (waiting !== null) {
      return this.#arrive(hash, waiting, password, place);
    }
    const user = await this.#newUser(name, password, false);
    return this.#starts.begin(user, place, "accountMade", {
      before: () => {
        this.#invited(hash);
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

  /**
   * The name of the account an invite opens, or null when it makes a new one.
   * @throws HttpError when the invite is not valid.
   */
  nameFor(invite: string): string | null {
    return this.#invited(Secrets.hash(invite))?.name ?? null;
  }

  /** Give the account that waited for someone its password, and sign them in. */
  async #arrive(
    hash: string,
    user: UserRecord,
    password: string,
    place: Place,
  ): Promise<NewSession> {
    PasswordRules.require(password, user.name);
    const passwordHash = await this.#passwords.hash(password);
    return this.#starts.begin(user, place, "accountMade", {
      before: () => {
        this.#invited(hash);
        this.#store.users.replacePassword(
          user.id,
          user.passwordHash,
          passwordHash,
        );
        this.#store.invites.deleteFor(user.id);
        // A password link made meanwhile would let someone else set another.
        this.#store.resets.end(user.id, this.#clock.now().toISOString());
      },
    });
  }

  /**
   * Whose account an invite opens, or null when it makes a new one.
   * @throws HttpError when it cannot be used now, or its person has come in another way.
   */
  #invited(hash: string): UserRecord | null {
    const invite = this.#store.invites.find(
      hash,
      this.#clock.now().toISOString(),
    );
    const user =
      invite?.userId === null || invite === null
        ? null
        : this.#store.users.find({ id: invite.userId });
    if (invite === null || (user !== null && user.waiting !== true)) {
      throw new HttpError(
        403,
        "forbidden",
        "This invite was used or has expired; ask for a new one",
      );
    }
    return user;
  }

  /** Check a new account's details and build its record. */
  async #newUser(
    name: string,
    password: string,
    owner: boolean,
  ): Promise<UserRecord> {
    const trimmed = AccountNames.accept(name);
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
