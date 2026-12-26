/** @file An account's own password: giving it again, and changing it. */

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { SqliteStore } from "../store/index.ts";
import { Attempts } from "./attempts.ts";
import type { PasswordGuesses } from "./password-guesses.ts";
import type { PasswordResets } from "./password-resets.ts";
import { PasswordRules } from "./password-rules.ts";
import type { PasswordHasher } from "./password.ts";
import type { Place } from "./place.ts";
import type { SecurityLog } from "./security-log.ts";
import type { Sessions } from "./sessions.ts";
import type { NewSession, SignedIn } from "./signed-in.ts";

/** What own password work with. */
export interface OwnPasswordDependencies {
  readonly store: SqliteStore;
  readonly clock: Clock;
  readonly sessions: Sessions;
  readonly log: SecurityLog;
  readonly passwords: PasswordHasher;
  readonly guesses: PasswordGuesses;
  readonly resets: PasswordResets;
}

/** Checks and changes the password of whoever is signed in. */
export class OwnPassword {
  readonly #store: SqliteStore;
  readonly #sessions: Sessions;
  readonly #log: SecurityLog;
  readonly #passwords: PasswordHasher;
  readonly #guesses: PasswordGuesses;
  readonly #resets: PasswordResets;
  /** Wrong passwords given in a session that is signed in. */
  readonly #bySession: Attempts;

  constructor({
    store,
    clock,
    sessions,
    log,
    passwords,
    guesses,
    resets,
  }: OwnPasswordDependencies) {
    this.#store = store;
    this.#sessions = sessions;
    this.#log = log;
    this.#passwords = passwords;
    this.#guesses = guesses;
    this.#resets = resets;
    this.#bySession = new Attempts(clock, { free: 5, firstWaitMs: 30 * 1000 });
  }

  /**
   * Take the password again, before a step that needs it.
   * @returns The hash it fits.
   * @throws HttpError when it is wrong, or there were too many wrong ones.
   */
  async confirm(
    { user, session }: SignedIn,
    password: string,
  ): Promise<string> {
    Attempts.requireNoWait(this.#bySession.wait(session.id));
    const counted = [[this.#bySession, session.id]] as const;
    const found = await this.#guesses.check(counted, { id: user.id }, password);
    if (found === null) {
      // Not 401, which would mean that the session is over.
      throw new HttpError(403, "forbidden", "That is not your password");
    }
    this.#bySession.clear(session.id);
    this.#sessions.confirm(session.id);
    return found.passwordHash;
  }

  /**
   * Throw unless the password was given lately in this session.
   * @throws HttpError with a code that makes the app ask for it.
   */
  requireConfirmed({ session }: SignedIn): void {
    if (!this.#sessions.isConfirmed(session)) {
      throw new HttpError(
        403,
        "confirmPassword",
        "Enter your password to go on",
      );
    }
  }

  /**
   * Change the password, and sign out everywhere else.
   * @returns The session to go on with, and how many others ended.
   * @throws HttpError when the current one is wrong or the new one is not acceptable.
   */
  async change(
    signedIn: SignedIn,
    current: string,
    next: string,
    place: Place,
  ): Promise<NewSession & { readonly ended: number }> {
    const { user, session } = signedIn;
    const before = await this.confirm(signedIn, current);
    if (next.normalize("NFC") === current.normalize("NFC")) {
      throw new HttpError(
        400,
        "badRequest",
        "The new password is the same as the current one",
      );
    }
    PasswordRules.require(next, user.name);
    const hash = await this.#passwords.hash(next);
    return this.#log.noting(user.id, "passwordChanged", place, () => {
      if (!this.#store.users.replacePassword(user.id, before, hash)) {
        throw new HttpError(
          409,
          "conflict",
          "The password was changed somewhere else just now",
        );
      }
      this.#sessions.requireStillThere(session);
      this.#resets.end(user.id);
      return { ...this.#sessions.endOthers(session), user };
    });
  }

  /** Forget failures too old to count. */
  cleanUp(): void {
    this.#bySession.cleanUp();
  }
}
