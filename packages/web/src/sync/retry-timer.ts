/** @file When the next sync is due. */

import type { Timers } from "./ports.ts";

/** The browser's own timers. */
export class BrowserTimers implements Timers {
  /** Schedule a call. */
  setTimeout(callback: () => void, ms: number): unknown {
    return globalThis.setTimeout(callback, ms);
  }

  /** Cancel a scheduled call. */
  clearTimeout(handle: unknown): void {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the handle is from the method above
    globalThis.clearTimeout(handle as number);
  }
}

/** One scheduled call at a time, later and later while it keeps failing. */
export class RetryTimer {
  static readonly #retryMs = [1_000, 2_000, 5_000, 15_000, 30_000] as const;

  readonly #timers: Timers;
  readonly #call: () => void;
  #handle: unknown = null;
  #failures = 0;

  constructor(timers: Timers, call: () => void) {
    this.#timers = timers;
    this.#call = call;
  }

  /** Whether a call is due. */
  get isSet(): boolean {
    return this.#handle !== null;
  }

  /** Call after some milliseconds, in place of any earlier plan. */
  set(ms: number): void {
    this.clear();
    this.#handle = this.#timers.setTimeout(() => {
      this.#handle = null;
      this.#call();
    }, ms);
  }

  /** Call again after a failure: soon at first, then less often. */
  setAfterFailure(): void {
    const waits = RetryTimer.#retryMs;
    this.set(waits[Math.min(this.#failures, waits.length - 1)] ?? waits[4]);
    this.#failures++;
  }

  /** A call worked, so the next failure is the first again. */
  succeeded(): void {
    this.#failures = 0;
  }

  /** Call no more. */
  clear(): void {
    if (this.#handle !== null) {
      this.#timers.clearTimeout(this.#handle);
      this.#handle = null;
    }
  }
}
