/** @file What a request must have before a route answers it. */

import type { Context } from "hono";

import type { AuthService, SessionUser } from "../auth/index.ts";
import { HttpError } from "../shared/errors.ts";
import type { AppContext } from "./request.ts";
import type { SessionCookies } from "./session-cookies.ts";

/** A step before a route. */
export type Guard = (
  context: AppContext,
  next: () => Promise<void>,
) => Promise<void>;

/** Lets requests through to the routes, or refuses them. */
export class Guards {
  readonly #auth: AuthService;
  readonly #cookies: SessionCookies;

  constructor(auth: AuthService, cookies: SessionCookies) {
    this.#auth = auth;
    this.#cookies = cookies;
  }

  /**
   * Whether the account signed in is the one the page belongs to. Another tab can sign in as
   * someone else, and this one must not go on in their name. A link names the account in its
   * address, because it cannot send a header.
   */
  static isMeant(context: Context, user: SessionUser | null): boolean {
    const meant =
      context.req.header("x-waymark-user") ?? context.req.query("account");
    return meant === undefined || user === null || meant === user.id;
  }

  /** For whoever is signed in. */
  signedIn(): Guard {
    return async (context, next) => {
      const found = this.#auth.authenticate(
        this.#cookies.read(context),
        context.get("place"),
      );
      if (found === null) {
        throw new HttpError(401, "unauthorized", "Sign in to continue");
      }
      if (!Guards.isMeant(context, found.user)) {
        throw new HttpError(401, "unauthorized", "Someone else signed in");
      }
      context.set("user", found.user);
      context.set("signedIn", found);
      await next();
    };
  }

  /** For steps that give lasting access: the password must have been given lately. */
  confirmed(): Guard {
    return async (context, next) => {
      if (context.req.method === "POST") {
        this.#auth.password.requireConfirmed(context.get("signedIn"));
      }
      await next();
    };
  }

  /**
   * For pages as new as the server. One from before an update does not say whose changes it sends.
   * It keeps them, and shows this.
   */
  static current(): Guard {
    return async ({ req }, next) => {
      if (
        req.header("x-waymark-client") === "web" &&
        req.header("x-waymark-user") === undefined
      ) {
        throw new HttpError(
          409,
          "conflict",
          "Waymark was updated; reload this page",
        );
      }
      await next();
    };
  }
}
