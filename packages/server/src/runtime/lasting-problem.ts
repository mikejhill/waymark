/** @file A problem that lasts is logged once, not every time it is met. */

import { Logger } from "../shared/logger.ts";

/** Logs a problem when it starts or changes. */
export class LastingProblem {
  readonly #logger: Logger;
  readonly #message: string;
  #current: string | null = null;

  constructor(logger: Logger, message: string) {
    this.#logger = logger;
    this.#message = message;
  }

  /** It went wrong, maybe again. */
  happened(error: unknown): void {
    const text = Logger.textOf(error);
    if (text !== this.#current) {
      this.#logger.failed(this.#message, error);
    }
    this.#current = text;
  }

  /** It went well: the next problem is a new one. */
  over(): void {
    this.#current = null;
  }
}
