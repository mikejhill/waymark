/** @file The routes for signing in and out, and for the first account and invited ones. */

import type { Context } from "hono";

import type { AuthService, NewSession, Place } from "../auth/index.ts";
import { HttpError } from "../shared/errors.ts";
import type { Logger } from "../shared/logger.ts";
import { Guards } from "./guards.ts";
import type { Identity } from "./identity.ts";
import { Requests, type App } from "./request.ts";
import type { SessionCookies } from "./session-cookies.ts";

/** What these routes work with. */
export interface SessionRoutesDependencies {
  readonly auth: AuthService;
  readonly cookies: SessionCookies;
  readonly identity: Identity;
  readonly logger: Logger;
}

/** The routes that start and end sessions. */
export class SessionRoutes {
  readonly #app: App;
  readonly #auth: AuthService;
  readonly #cookies: SessionCookies;
  readonly #identity: Identity;
  readonly #logger: Logger;

  constructor(
    app: App,
    { auth, cookies, identity, logger }: SessionRoutesDependencies,
  ) {
    this.#app = app;
    this.#auth = auth;
    this.#cookies = cookies;
    this.#identity = identity;
    this.#logger = logger;
  }

  /** Add the routes that start a session, or say whether there is one. */
  add(): void {
    this.#app.get("/api/session", (context) => {
      const signedIn = this.#identity.open(context);
      return context.json({
        setupRequired: this.#auth.accounts.setupRequired(),
        resetsByEmail: this.#auth.recovery.byEmail,
        user: signedIn?.user ?? null,
        expiresAt: signedIn?.session.expiresAt ?? null,
      });
    });

    this.#app.post("/api/setup", async (context) => {
      const { name, password } = Requests.credentials(
        await Requests.jsonBody(context),
      );
      return this.#start(
        context,
        await this.#auth.accounts.setup(name, password, context.get("place")),
      );
    });

    this.#app.post("/api/join/check", async (context) => {
      const token = Requests.stringField(
        await Requests.jsonBody(context),
        "token",
      );
      return context.json({ name: this.#auth.accounts.nameFor(token) });
    });

    this.#app.post("/api/join", async (context) => {
      const body = await Requests.jsonBody(context);
      const { name, password } = Requests.credentials(body);
      const token = Requests.stringField(body, "token");
      return this.#start(
        context,
        await this.#auth.accounts.join(
          token,
          name,
          password,
          context.get("place"),
        ),
      );
    });

    this.#addSignIn();
  }

  /** Add the route that ends the session. */
  addSignOut(): void {
    this.#app.post("/api/sign-out", async (context) => {
      const from = Requests.optionalField(
        await Requests.jsonBody(context),
        "from",
      );
      const token = this.#cookies.read(context);
      const place = context.get("place");
      const signedIn = this.#auth.authenticate(token, place);
      const isMeant = Guards.isMeant(context, signedIn?.user ?? null);
      if (from === "everywhere") {
        if (signedIn === null || !isMeant) {
          // The other sessions of the account would stay, and nobody would know.
          throw new HttpError(401, "unauthorized", "Sign in to continue");
        }
        this.#auth.endAll(signedIn, place);
      }
      if (isMeant) {
        this.#auth.signOut(token);
        this.#cookies.clear(context);
      }
      return context.json({ signedOut: true });
    });
  }

  /** Add the routes for a password, and for the code that can follow it. */
  #addSignIn(): void {
    this.#app.post("/api/sign-in", async (context) => {
      const { name, password } = Requests.credentials(
        await Requests.jsonBody(context),
      );
      const place = context.get("place");
      const next = await this.#loggingRefusals(place, async () =>
        this.#auth.signIns.start(name, password, place),
      );
      return "challenge" in next
        ? context.json(next)
        : this.#start(context, next);
    });

    this.#app.post("/api/sign-in/code", async (context) => {
      const body = await Requests.jsonBody(context);
      const challenge = Requests.stringField(body, "challenge");
      const code = Requests.stringField(body, "code");
      const place = context.get("place");
      return this.#start(
        context,
        await this.#loggingRefusals(place, () =>
          this.#auth.signIns.finish(challenge, code, place),
        ),
      );
    });
  }

  /** Give a browser its session, and say whose it is. */
  #start(context: Context, session: NewSession): Response {
    this.#cookies.set(context, session);
    return context.json({
      user: session.user,
      expiresAt: session.expiresAt.toISOString(),
    });
  }

  /** Try to sign someone in, and log when that is refused. */
  async #loggingRefusals<T>(
    { address }: Place,
    work: () => T | Promise<T>,
  ): Promise<T> {
    try {
      return await work();
    } catch (error: unknown) {
      if (error instanceof HttpError) {
        // Not the name: people type their password there by mistake.
        this.#logger.log("warn", "Sign-in refused", {
          address,
          status: error.status,
        });
      }
      throw error;
    }
  }
}
