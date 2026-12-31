/** @file The cookie that says which session a browser has. */

import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

import type { NewSession } from "../auth/index.ts";

/** Sets, reads, and clears the session cookie. */
export class SessionCookies {
  readonly #secure: boolean;
  readonly #pathOf: (context: Context) => string;

  /**
   * Cookies for one server.
   * @param secure - Whether browsers reach this server over HTTPS only.
   * @param pathOf - The path Waymark is under, without a slash at the end; none, if left out.
   */
  constructor(
    secure: boolean,
    pathOf: (context: Context) => string = () => "",
  ) {
    this.#secure = secure;
    this.#pathOf = pathOf;
  }

  /** The token a browser sent, if any. */
  read(context: Context): string | undefined {
    return getCookie(context, this.#nameFor(context));
  }

  /** Give a browser a session. */
  set(context: Context, session: NewSession): void {
    setCookie(context, this.#nameFor(context), session.token, {
      httpOnly: true,
      sameSite: "Strict",
      secure: this.#secure,
      path: `${this.#pathOf(context)}/`,
      expires: session.expiresAt,
    });
  }

  /** Take the session away from a browser. */
  clear(context: Context): void {
    deleteCookie(context, this.#nameFor(context), {
      path: `${this.#pathOf(context)}/`,
      secure: this.#secure,
    });
  }

  /**
   * The name of the session cookie. Browsers take a `__Host-` cookie only over HTTPS and only from this
   * host, and one from before HTTPS, which they would still send in the open, no longer signs in.
   */
  #nameFor(context: Context): string {
    if (!this.#secure) {
      return "waymark_session";
    }
    // The stricter kind is for a whole host only, not for a path on it.
    return this.#pathOf(context) === ""
      ? "__Host-waymark_session"
      : "__Secure-waymark_session";
  }
}
