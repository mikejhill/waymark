/** @file Checking a password that someone typed. */

import type { SqliteStore, UserRecord } from "../store/index.ts";
import type { Attempts } from "./attempts.ts";
import { PasswordHasher } from "./password.ts";

/** Checks passwords, counting the wrong ones. */
export class PasswordGuesses {
  readonly #store: SqliteStore;
  readonly #passwords: PasswordHasher;

  constructor(store: SqliteStore, passwords: PasswordHasher) {
    this.#store = store;
    this.#passwords = passwords;
  }

  /** Check a password as a guess that counts, unless it is right or could not be checked. */
  async check(
    counted: readonly (readonly [Attempts, string])[],
    by: { id: string } | { name: string },
    password: string,
  ): Promise<UserRecord | null> {
    let isWrong = false;
    for (const [attempts, key] of counted) {
      attempts.open(key);
    }
    try {
      const user = await this.#withPassword(by, password);
      isWrong = user === null;
      return user;
    } finally {
      for (const [attempts, key] of counted) {
        attempts.close(key, isWrong);
      }
    }
  }

  /** The user with this password, or null. An old hash is replaced on the way. */
  async #withPassword(
    by: { id: string } | { name: string },
    password: string,
  ): Promise<UserRecord | null> {
    const before = this.#store.users.find(by);
    const right = await this.#passwords.verify(
      password,
      // An account without a password takes as long as any other, and is as closed.
      before === null || before.passwordHash === ""
        ? null
        : before.passwordHash,
    );
    if (before === null || !right) {
      return null;
    }
    // The password may have been changed while it was checked, or while it was hashed again.
    return (await this.#isKept(before, password))
      ? this.#store.users.find({ id: before.id })
      : this.#withPassword(by, password);
  }

  /** Bring a hash up to date; returns whether it was still the user's until then. */
  async #isKept(
    { id, passwordHash }: UserRecord,
    password: string,
  ): Promise<boolean> {
    return this.#store.users.replacePassword(
      id,
      passwordHash,
      PasswordHasher.isOutdated(passwordHash)
        ? await this.#passwords.hash(password)
        : passwordHash,
    );
  }
}
