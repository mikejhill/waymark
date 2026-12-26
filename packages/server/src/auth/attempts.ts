/** @file Growing waits after wrong guesses. */

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";

/** How many wrong guesses are free, and how long the first wait after them is; each next one doubles. */
export interface Allowance {
  readonly free: number;
  readonly firstWaitMs: number;
}

/** What is remembered for one key. */
interface Tally {
  readonly wrong: number;
  /** Guesses that are being checked, which count until then, so that many sent at once count too. */
  readonly open: number;
  /** When the last wrong one was. */
  readonly last: number;
}

/** Counts wrong guesses by key and says how long the next one has to wait. */
export class Attempts {
  /** How many keys to remember, so that made-up ones cannot fill the memory. */
  static readonly #maxTracked = 10_000;
  /** Guesses are forgotten this long after the last one. */
  static readonly #forgetMs = 60 * 60 * 1000;
  static readonly #maxWaitMs = 15 * 60 * 1000;

  readonly #clock: Clock;
  readonly #allowance: Allowance;
  readonly #tallies = new Map<string, Tally>();

  constructor(clock: Clock, allowance: Allowance) {
    this.#clock = clock;
    this.#allowance = allowance;
  }

  /**
   * Throw when there is still time to wait.
   * @throws HttpError that says how long.
   */
  static requireNoWait(
    ms: number,
    what: "wrong tries" | "requests" = "wrong tries",
  ): void {
    if (ms > 0) {
      throw new HttpError(
        429,
        "tooManyRequests",
        `Too many ${what}; try again in ${Attempts.#inWords(ms)}`,
        Math.ceil(ms / 1000),
      );
    }
  }

  /** What is remembered for a key, unless it is too old to count. */
  #tally(key: string): Tally | null {
    const tally = this.#tallies.get(key);
    return tally === undefined ||
      (tally.open === 0 &&
        this.#clock.now().getTime() - tally.last >= Attempts.#forgetMs)
      ? null
      : tally;
  }

  /** How many milliseconds until another guess is taken; 0 when it is taken now. */
  wait(key: string): number {
    const tally = this.#tally(key);
    const { free, firstWaitMs } = this.#allowance;
    const count = tally === null ? 0 : tally.wrong + tally.open;
    if (tally === null || count < free) {
      return 0;
    }
    const now = this.#clock.now().getTime();
    const wait = Math.min(
      Attempts.#maxWaitMs,
      firstWaitMs * 2 ** (count - free),
    );
    return Math.max(0, (tally.open > 0 ? now : tally.last) + wait - now);
  }

  /** Count a guess that is about to be checked; follow it with `close`. */
  open(key: string): void {
    const { wrong, open, last } = this.#tally(key) ?? {
      wrong: 0,
      open: 0,
      last: this.#clock.now().getTime(),
    };
    // Put last, so that the first is the one that was used least recently.
    this.#tallies.delete(key);
    this.#tallies.set(key, { wrong, open: open + 1, last });
    const [oldest] = this.#tallies.keys();
    if (this.#tallies.size > Attempts.#maxTracked && oldest !== undefined) {
      this.#tallies.delete(oldest);
    }
  }

  /** Say how an opened guess turned out. One that was not wrong leaves things as they were. */
  close(key: string, isWrong: boolean): void {
    const tally = this.#tallies.get(key);
    if (tally !== undefined) {
      const open = Math.max(0, tally.open - 1);
      this.#tallies.set(
        key,
        isWrong
          ? { wrong: tally.wrong + 1, open, last: this.#clock.now().getTime() }
          : { ...tally, open },
      );
    }
  }

  /** Forget the wrong guesses for a key; those that are still being checked go on counting. */
  clear(key: string): void {
    const tally = this.#tallies.get(key);
    if (tally !== undefined && tally.open > 0) {
      this.#tallies.set(key, { ...tally, wrong: 0 });
    } else {
      this.#tallies.delete(key);
    }
  }

  /** Drop what is too old to count. */
  cleanUp(): void {
    for (const key of [...this.#tallies.keys()]) {
      if (this.#tally(key) === null) {
        this.#tallies.delete(key);
      }
    }
  }

  /** A length of time in words, rounded up. */
  static #inWords(ms: number): string {
    const seconds = Math.ceil(ms / 1000);
    if (seconds < 60) {
      return `${String(seconds)} ${seconds === 1 ? "second" : "seconds"}`;
    }
    const minutes = Math.ceil(seconds / 60);
    return `${String(minutes)} ${minutes === 1 ? "minute" : "minutes"}`;
  }
}
