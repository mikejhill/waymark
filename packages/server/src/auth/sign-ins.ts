/** @file Signing in with a password, and with a code where the account asks for one. */

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { SqliteStore } from "../store/index.ts";
import { Attempts } from "./attempts.ts";
import type { PasswordGuesses } from "./password-guesses.ts";
import { Networks, type Place } from "./place.ts";
import type { SecurityLog } from "./security-log.ts";
import type { SessionStarts } from "./session-starts.ts";
import type { NewSession } from "./signed-in.ts";
import { TwoStep } from "./two-step.ts";

/** The right password for an account that also asks for a code: what to send the code with. */
export interface CodeNeeded {
  readonly challenge: string;
}

/** What signing in works with. */
export interface SignInsDependencies {
  readonly store: SqliteStore;
  readonly clock: Clock;
  readonly log: SecurityLog;
  readonly twoStep: TwoStep;
  readonly starts: SessionStarts;
  readonly guesses: PasswordGuesses;
}

/** Lets people in, and slows down whoever guesses. */
export class SignIns {
  static readonly #secondMs = 1000;

  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #log: SecurityLog;
  readonly #twoStep: TwoStep;
  readonly #starts: SessionStarts;
  readonly #guesses: PasswordGuesses;
  /** Wrong passwords for one name from one network: a person mistyping, or a simple attack. */
  readonly #byPair: Attempts;
  /** Wrong passwords from one network for any name: one password tried on everybody. */
  readonly #byNetwork: Attempts;
  /** Wrong passwords for one name from anywhere: many machines against one account. */
  readonly #byName: Attempts;
  /** Wrong codes for one account, from someone who has its password. */
  readonly #byCode: Attempts;

  constructor({
    store,
    clock,
    log,
    twoStep,
    starts,
    guesses,
  }: SignInsDependencies) {
    this.#store = store;
    this.#clock = clock;
    this.#log = log;
    this.#twoStep = twoStep;
    this.#starts = starts;
    this.#guesses = guesses;
    this.#byPair = new Attempts(clock, {
      free: 5,
      firstWaitMs: 30 * SignIns.#secondMs,
    });
    this.#byNetwork = new Attempts(clock, {
      free: 30,
      firstWaitMs: 60 * SignIns.#secondMs,
    });
    this.#byName = new Attempts(clock, {
      free: 50,
      firstWaitMs: 60 * SignIns.#secondMs,
    });
    this.#byCode = new Attempts(clock, {
      free: 5,
      firstWaitMs: 30 * SignIns.#secondMs,
    });
  }

  /**
   * Check a name and password, and start a session unless the account also asks for a code.
   * @throws HttpError when the details are wrong or there were too many recent failures.
   */
  async withPassword(
    name: string,
    password: string,
    place: Place,
  ): Promise<NewSession | CodeNeeded> {
    // Names are at most 60 characters, so a longer one only takes up room.
    const account = name.trim().toLowerCase().slice(0, 60);
    const network = Networks.networkOf(place.address);
    const pair = `${account}|${network}`;
    const known = this.#store.users.find({ name: name.trim() });
    Attempts.requireNoWait(
      Math.max(
        this.#byPair.wait(pair),
        this.#byNetwork.wait(network),
        // Not where the account is in use, or a stranger's guesses would keep its owner out.
        known !== null && this.#isFamiliar(known.id, network)
          ? 0
          : this.#byName.wait(account),
      ),
    );
    const counted = [
      [this.#byPair, pair],
      [this.#byNetwork, network],
      [this.#byName, account],
    ] as const;
    const user = await this.#guesses.check(
      counted,
      { name: name.trim() },
      password,
    );
    if (user === null) {
      const mustWait = counted.some(
        ([attempts, key]) => attempts.wait(key) > 0,
      );
      if (mustWait && known !== null) {
        this.#log.record(known.id, "guessed", place);
      }
      throw new HttpError(
        401,
        "unauthorized",
        "The name or password is not right",
      );
    }
    this.#byPair.clear(pair);
    return this.#twoStep.status(user.id).on
      ? { challenge: this.#twoStep.challenge(user) }
      : this.#starts.begin(user, place, "signedIn");
  }

  /**
   * Finish signing in with a code from the authenticator app, or a recovery code.
   * @throws HttpError when it is wrong, there were too many wrong ones, or it is too late.
   */
  withCode(challenge: string, code: string, place: Place): NewSession {
    const answering = this.#twoStep.answering(challenge);
    if (answering === null) {
      throw new HttpError(
        401,
        "signInAgain",
        "That took too long or too many tries; enter your password again",
      );
    }
    const { user, confirmedAt } = answering;
    // Not for recovery codes, which nobody can guess: whoever has the password would keep the owner out.
    if (!TwoStep.isRecoveryCode(code)) {
      Attempts.requireNoWait(this.#byCode.wait(user.id));
    }
    const right = this.#twoStep.check(user.id, code);
    if (right === null) {
      this.#byCode.open(user.id);
      this.#byCode.close(user.id, true);
      this.#log.record(user.id, "codeWrong", place);
      throw new HttpError(401, "unauthorized", "That code is not right");
    }
    const session = this.#starts.begin(
      user,
      place,
      right.kind === "recovery" ? "recoveryUsed" : "signedIn",
      { before: right.use, confirmedAt },
    );
    this.#twoStep.finish(challenge);
    this.#byCode.clear(user.id);
    return session;
  }

  /** Whether a user is signed in somewhere on a network. */
  #isFamiliar(userId: string, network: string): boolean {
    return this.#store.sessions
      .of(userId, this.#clock.now().toISOString())
      .some(({ address }) => Networks.networkOf(address) === network);
  }

  /** Forget the wrong passwords for an account that got a new one: whoever forgot theirs has tried a few. */
  forgive(name: string, place: Place): void {
    const account = name.toLowerCase();
    this.#byName.clear(account);
    this.#byPair.clear(`${account}|${Networks.networkOf(place.address)}`);
  }

  /** Forget failures too old to count. */
  cleanUp(): void {
    for (const attempts of [
      this.#byPair,
      this.#byNetwork,
      this.#byName,
      this.#byCode,
    ]) {
      attempts.cleanUp();
    }
  }
}
