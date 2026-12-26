/** @file Who is signed in, and with which session. */

import type { SessionRecord } from "../store/index.ts";
import type { SessionToken } from "./sessions.ts";

/** A signed-in user's public details. */
export interface SessionUser {
  readonly id: string;
  readonly name: string;
  /** True for the account that set the server up. */
  readonly owner: boolean;
}

/** A new session: the token goes in a cookie, and is stored only as a hash. */
export interface NewSession extends SessionToken {
  readonly user: SessionUser;
}

/** A session in use, and whose it is. */
export interface SignedIn {
  readonly user: SessionUser;
  readonly session: SessionRecord;
}
