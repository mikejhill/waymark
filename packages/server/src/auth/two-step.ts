/** @file Two-step sign-in: a code from an authenticator app, or a recovery code, after the password. */

import { randomBytes } from "node:crypto";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import { Secrets } from "../shared/secret.ts";
import type { SqliteStore, UserRecord } from "../store/index.ts";
import { Base32, Totp } from "./totp.ts";

/** Whether an account asks for a code, and how many recovery codes are left. */
export interface TwoStepStatus {
  readonly on: boolean;
  readonly codesLeft: number;
}

/** What an authenticator app needs to make codes. */
export interface TwoStepSetup {
  readonly secret: string;
  /** Opens an authenticator app, also from a QR code. */
  readonly address: string;
}

/** A right code. */
export interface RightCode {
  readonly kind: "app" | "recovery";
  /** Uses the code up, or throws when it was used already. */
  readonly use: () => void;
}

/** What someone who gave the right password still has to finish. */
interface Challenge {
  readonly userId: string;
  /** The hash that the password fitted: a change of it in between ends this. */
  readonly passwordHash: string;
  /** The app's secret: turning two-step sign-in off and on again ends this too. */
  readonly secret: string;
  /** When the password was given. */
  readonly confirmedAt: Date;
  readonly expires: number;
  readonly tries: number;
}

/** Someone at their second step. */
export interface Answering {
  readonly user: UserRecord;
  readonly confirmedAt: Date;
}

/** Turns two-step sign-in on and off, and checks codes. */
export class TwoStep {
  static readonly #codes = 10;
  /** How long someone has for the second step, and how many tries. */
  static readonly #challengeMs = 5 * 60 * 1000;
  static readonly #challengeTries = 5;
  /** How many people can be between the steps; the one that began first makes room. */
  static readonly #maxChallenges = 1000;

  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #challenges = new Map<string, Challenge>();

  constructor(store: SqliteStore, clock: Clock) {
    this.#store = store;
    this.#clock = clock;
  }

  /** Whether an account asks for a code, and how many recovery codes are left. */
  status(userId: string): TwoStepStatus {
    return {
      on: this.#store.twoStep.find(userId)?.enabled ?? false,
      codesLeft: this.#store.twoStep.countRecoveryCodes(userId),
    };
  }

  /**
   * Make a secret for an authenticator app. Nothing changes until a code shows that it works.
   * @throws HttpError when two-step sign-in is on already.
   */
  start(userId: string, name: string): TwoStepSetup {
    if (this.status(userId).on) {
      throw new HttpError(
        409,
        "conflict",
        "Two-step sign-in is on already; turn it off first to use another app",
      );
    }
    const secret = Totp.newSecret();
    this.#store.twoStep.put(userId, secret);
    return { secret, address: Totp.address(name, secret) };
  }

  /**
   * Turn it on with a code from the app.
   * @returns The recovery codes, which cannot be read back later.
   * @throws HttpError when the code is not right or nothing was started.
   */
  enable(userId: string, code: string): string[] {
    const found = this.#store.twoStep.find(userId);
    if (found === null || found.enabled) {
      throw new HttpError(
        409,
        "conflict",
        "Start again from Security settings",
      );
    }
    const step = Totp.stepOf(
      found.secret,
      TwoStep.#plain(code),
      this.#clock.now(),
    );
    if (step === null) {
      throw new HttpError(
        400,
        "badRequest",
        "That code is not right; check that the time on both devices is",
      );
    }
    this.#store.twoStep.useCode(userId, step);
    return this.renewCodes(userId);
  }

  /** Replace the recovery codes; returns the new ones, which cannot be read back later. */
  renewCodes(userId: string): string[] {
    const codes = TwoStep.#newCodes();
    this.#store.twoStep.replaceRecoveryCodes(
      userId,
      codes.map((code) => Secrets.hash(TwoStep.#plain(code))),
    );
    return codes;
  }

  /** Turn it off, and forget the secret and the recovery codes. */
  disable(userId: string): void {
    this.#store.twoStep.delete(userId);
  }

  /**
   * Check a code for signing in, without using it up yet.
   * @returns Null when it is not right.
   */
  check(userId: string, code: string): RightCode | null {
    if (TwoStep.isRecoveryCode(code)) {
      const hash = Secrets.hash(TwoStep.#plain(code));
      return this.#store.twoStep.hasRecoveryCode(userId, hash)
        ? {
            kind: "recovery",
            use: () => {
              TwoStep.#requireUnused(
                this.#store.twoStep.deleteRecoveryCode(userId, hash),
              );
            },
          }
        : null;
    }
    const found = this.#store.twoStep.find(userId);
    const step =
      found === null
        ? null
        : Totp.stepOf(found.secret, TwoStep.#plain(code), this.#clock.now());
    return step === null
      ? null
      : {
          kind: "app",
          use: () => {
            TwoStep.#requireUnused(this.#store.twoStep.useCode(userId, step));
          },
        };
  }

  /** Remember that someone gave the right password; returns the secret to go on with. */
  challenge({ id, passwordHash }: UserRecord): string {
    const token = Secrets.create();
    const now = this.#clock.now();
    this.#challenges.set(Secrets.hash(token), {
      userId: id,
      passwordHash,
      secret: this.#store.twoStep.find(id)?.secret ?? "",
      confirmedAt: now,
      expires: now.getTime() + TwoStep.#challengeMs,
      tries: 0,
    });
    const [oldest] = this.#challenges.keys();
    if (
      this.#challenges.size > TwoStep.#maxChallenges &&
      oldest !== undefined
    ) {
      this.#challenges.delete(oldest);
    }
    return token;
  }

  /** Whose second step a secret is for, counting a try; null when it is over. */
  answering(token: string): Answering | null {
    const key = Secrets.hash(token);
    const found = this.#challenges.get(key);
    const user =
      found === undefined ? null : this.#store.users.find({ id: found.userId });
    if (
      found === undefined ||
      found.expires <= this.#clock.now().getTime() ||
      found.tries >= TwoStep.#challengeTries ||
      user?.passwordHash !== found.passwordHash ||
      this.#store.twoStep.find(user.id)?.secret !== found.secret
    ) {
      this.#challenges.delete(key);
      return null;
    }
    this.#challenges.set(key, { ...found, tries: found.tries + 1 });
    return { user, confirmedAt: found.confirmedAt };
  }

  /** End a second step that was finished. */
  finish(token: string): void {
    this.#challenges.delete(Secrets.hash(token));
  }

  /** Forget second steps that nobody finished. */
  cleanUp(): void {
    const now = this.#clock.now().getTime();
    for (const [key, { expires }] of this.#challenges) {
      if (expires <= now) {
        this.#challenges.delete(key);
      }
    }
  }
  /** Whether something typed is meant as a recovery code rather than one from an app. */
  static isRecoveryCode(code: string): boolean {
    return /[A-Za-z]/.test(code) || TwoStep.#plain(code).length > 6;
  }

  /** Throw when a code was used up. */
  static #requireUnused(unused: boolean): void {
    if (!unused) {
      throw new HttpError(
        401,
        "unauthorized",
        "That code was used already; wait for the next one",
      );
    }
  }

  /** A recovery code without what people type between its letters. */
  static #plain(code: string): string {
    return code.replaceAll(/[^A-Za-z0-9]/g, "").toUpperCase();
  }

  /** New recovery codes, each of 50 random bits. */
  static #newCodes(): string[] {
    return Array.from({ length: TwoStep.#codes }, () => {
      const code = Base32.encode(randomBytes(7)).slice(0, 10);
      return `${code.slice(0, 5)}-${code.slice(5)}`;
    });
  }
}
