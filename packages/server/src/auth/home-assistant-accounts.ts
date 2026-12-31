/** @file Accounts for people whom Home Assistant signs in: made the first time, without a password. */

import { randomUUID } from "node:crypto";

import type { Clock } from "../shared/clock.ts";
import type { SqliteStore, UserRecord } from "../store/index.ts";
import type { Place } from "./place.ts";
import type { SessionStarts } from "./session-starts.ts";
import type { NewSession } from "./signed-in.ts";
import type { UserInitializer } from "./user-initializer.ts";

/** Someone who is signed in to Home Assistant, as it describes them. */
export interface HomeAssistantUser {
  readonly id: string;
  /** What to call them; can be empty. */
  readonly name: string;
}

/** What these accounts work with. */
export interface HomeAssistantAccountsDependencies {
  readonly store: SqliteStore;
  readonly clock: Clock;
  readonly starts: SessionStarts;
  readonly initialize: UserInitializer;
}

/** Finds and makes the accounts of Home Assistant users. */
export class HomeAssistantAccounts {
  static readonly #maxName = 60;
  /** No password fits this, so the account cannot be entered any other way until it gets one. */
  static readonly #noPassword = "";

  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #starts: SessionStarts;
  readonly #initialize: UserInitializer;

  constructor({
    store,
    clock,
    starts,
    initialize,
  }: HomeAssistantAccountsDependencies) {
    this.#store = store;
    this.#clock = clock;
    this.#starts = starts;
    this.#initialize = initialize;
  }

  /** The account of a Home Assistant user, or null when they have none yet. */
  accountOf(homeAssistantId: string): string | null {
    return this.#store.homeAssistant.accountOf(homeAssistantId);
  }

  /** Begin a session for someone Home Assistant signed in. The first one ever owns the server. */
  begin(person: HomeAssistantUser, place: Place): NewSession {
    const id = this.#store.homeAssistant.accountOf(person.id);
    const known = id === null ? null : this.#store.users.find({ id });
    if (known !== null) {
      return this.#starts.begin(known, place, "signedIn");
    }
    const user: UserRecord = {
      id: randomUUID(),
      name: this.#freeName(person.name),
      passwordHash: HomeAssistantAccounts.#noPassword,
      createdAt: this.#clock.now().toISOString(),
      rev: 0,
      owner: this.#store.users.count() === 0,
    };
    return this.#starts.begin(user, place, "accountMade", {
      before: () => {
        this.#store.users.insert(user);
        this.#store.homeAssistant.insert(person.id, user.id);
        this.#initialize(user.id);
      },
    });
  }

  /** A name nobody here has, as close as can be to the wanted one. */
  #freeName(wanted: string): string {
    const given = wanted.trim().slice(0, HomeAssistantAccounts.#maxName).trim();
    const name = given === "" ? "Home Assistant user" : given;
    let free = name;
    for (
      let count = 2;
      this.#store.users.find({ name: free }) !== null;
      count++
    ) {
      const suffix = ` ${String(count)}`;
      free = `${name.slice(0, HomeAssistantAccounts.#maxName - suffix.length)}${suffix}`;
    }
    return free;
  }
}
