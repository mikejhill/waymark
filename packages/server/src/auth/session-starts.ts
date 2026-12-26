/** @file The start of a session. */

import type { UserRecord } from "../store/index.ts";
import type { Place } from "./place.ts";
import type { SecurityLog } from "./security-log.ts";
import type { Sessions } from "./sessions.ts";
import type { NewSession, SessionUser } from "./signed-in.ts";

/** What goes with the start of a session. */
interface SessionStart {
  /** What has to happen first, or the session does not start. */
  readonly before?: () => void;
  /** When the password was given, if not now. */
  readonly confirmedAt?: Date;
}

/** Starts sessions, and notes each with its account. */
export class SessionStarts {
  readonly #log: SecurityLog;
  readonly #sessions: Sessions;

  constructor(log: SecurityLog, sessions: Sessions) {
    this.#log = log;
    this.#sessions = sessions;
  }

  /** Start a session and note it, or do none of it. */
  begin(
    user: UserRecord,
    place: Place,
    event: "accountMade" | "signedIn" | "recoveryUsed",
    { before, confirmedAt }: SessionStart = {},
  ): NewSession {
    return this.#log.noting(user.id, event, place, () => {
      before?.();
      return {
        ...this.#sessions.begin(user.id, place, confirmedAt),
        user: SessionStarts.userOf(user),
      };
    });
  }

  /** What a session tells the client about its user. */
  static userOf({ id, name, owner }: UserRecord): SessionUser {
    return { id, name, owner };
  }
}
