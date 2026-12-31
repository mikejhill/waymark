/** @file Who a request is from: whoever the session cookie says. */

import type { AuthService, SignedIn } from "../auth/index.ts";
import type { AppContext } from "./request.ts";
import type { SessionCookies } from "./session-cookies.ts";

/** Tells who is signed in. */
export interface Identity {
  /** Whether people have a password here, to be asked for again before steps that need it. */
  readonly hasPasswords: boolean;
  /** Who sent a request, or null when nobody is signed in. */
  find: (context: AppContext) => SignedIn | null;
  /** The same as a page opens, which can begin a session. */
  open: (context: AppContext) => SignedIn | null;
}

/** Goes by the session cookie, which people get for their password. */
export class CookieIdentity implements Identity {
  readonly hasPasswords = true;
  readonly #auth: AuthService;
  readonly #cookies: SessionCookies;

  constructor(auth: AuthService, cookies: SessionCookies) {
    this.#auth = auth;
    this.#cookies = cookies;
  }

  /** Whose session the cookie stands for. */
  find(context: AppContext): SignedIn | null {
    return this.#auth.authenticate(
      this.#cookies.read(context),
      context.get("place"),
    );
  }

  /** Opening a page signs nobody in. */
  open(context: AppContext): SignedIn | null {
    return this.find(context);
  }
}
