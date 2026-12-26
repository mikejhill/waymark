/** @file The time source, injected so tests control it. */

/** Supplies the current time. */
export interface Clock {
  /** The current instant. */
  now(): Date;
}

/** The real clock. */
export class SystemClock implements Clock {
  /** The current instant. */
  now(): Date {
    return new Date();
  }
}
