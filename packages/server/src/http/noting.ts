/** @file Notes with the account what gives lasting access. */

import type { AuthService, SecurityEvent } from "../auth/index.ts";
import type { AppContext } from "./request.ts";

/** Notes with the account what gives lasting access. */
export class Noting {
  readonly #auth: AuthService;

  constructor(auth: AuthService) {
    this.#auth = auth;
  }

  /** Do something that gives lasting access, and note it with the account, or do neither. */
  noted<T>(context: AppContext, event: SecurityEvent, work: () => T): T {
    return this.#auth.steps.take(
      context.get("signedIn"),
      event,
      context.get("place"),
      work,
    );
  }
}
