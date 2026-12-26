/** @file Steps that change how an account is protected. */

import type { Place } from "./place.ts";
import type { SecurityEvent, SecurityLog } from "./security-log.ts";
import type { Sessions } from "./sessions.ts";
import type { SignedIn } from "./signed-in.ts";

/** Takes steps for someone who is signed in, and notes them with the account. */
export class ProtectedSteps {
  readonly #log: SecurityLog;
  readonly #sessions: Sessions;

  constructor(log: SecurityLog, sessions: Sessions) {
    this.#log = log;
    this.#sessions = sessions;
  }

  /**
   * Do something that gives lasting access or changes how the account is protected, and note it,
   * or do neither. Does nothing when the session ended while the request was read.
   * @param work - Must not begin a transaction of its own.
   */
  take<T>(
    { user, session }: SignedIn,
    event: SecurityEvent,
    place: Place,
    work: () => T,
  ): T {
    return this.#log.noting(user.id, event, place, () => {
      this.#sessions.requireStillThere(session);
      return work();
    });
  }
}
