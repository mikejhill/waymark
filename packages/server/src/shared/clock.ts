/** @file The time source, injected so tests control it. */

/** Supplies the current time. */
export interface Clock {
  /** The current instant. */
  now(): Date;
}

/** The real clock. */
export const systemClock: Clock = { now: () => new Date() };
