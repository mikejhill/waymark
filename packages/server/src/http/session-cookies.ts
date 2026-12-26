/** @file The cookie that says which session a browser has. */

import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

import type { NewSession } from "../auth/index.ts";

/** Sets, reads, and clears the session cookie. */
export class SessionCookies {
  readonly #secure: boolean;

  constructor(secure: boolean) {
    this.#secure = secure;
  }

  /** The token a browser sent, if any. */
  read(context: Context): string | undefined {
    return getCookie(context, this.#name);
  }

  /** Give a browser a session. */
  set(context: Context, session: NewSession): void {
    setCookie(context, this.#name, session.token, {
      httpOnly: true,
      sameSite: "Strict",
      secure: this.#secure,
      path: "/",
      expires: session.expiresAt,
    });
  }

  /** Take the session away from a browser. */
  clear(context: Context): void {
    deleteCookie(context, this.#name, { path: "/", secure: this.#secure });
  }

  /**
   * The name of the session cookie. Browsers take a `__Host-` cookie only over HTTPS and only from this
   * host, and one from before HTTPS, which they would still send in the open, no longer signs in.
   */
  get #name(): string {
    return this.#secure ? "__Host-waymark_session" : "waymark_session";
  }
}
