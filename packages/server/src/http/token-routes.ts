/** @file The routes for the tokens other programs use. */

import type { AuthService } from "../auth/index.ts";
import { HttpError } from "../shared/errors.ts";
import type { TokenService } from "../tokens/index.ts";
import { Noting } from "./noting.ts";
import { TOKENS_PATH } from "./paths.ts";
import { Requests, type App } from "./request.ts";

/** What a program needs to know about the certificate it meets at the API. */
export interface ApiCertificate {
  /** What to compare it with, or null when Waymark did not make it. */
  readonly fingerprint: string | null;
  /** The names that the owner's own certificate is for; none for one Waymark made. */
  readonly names: readonly string[];
}

/** What `TokenRoutes` works with. */
export interface TokenRoutesDependencies {
  readonly app: App;
  readonly tokens: TokenService;
  readonly auth: AuthService;
  readonly certificate: () => ApiCertificate;
}

/** The routes for the tokens of the API. */
export class TokenRoutes {
  readonly #app: App;
  readonly #tokens: TokenService;
  readonly #auth: AuthService;
  readonly #certificate: () => ApiCertificate;

  constructor({ app, tokens, auth, certificate }: TokenRoutesDependencies) {
    this.#app = app;
    this.#tokens = tokens;
    this.#auth = auth;
    this.#certificate = certificate;
  }

  /** Add the routes that manage the tokens other programs use. */
  add(): void {
    this.#app.get(TOKENS_PATH, (context) =>
      context.json({ tokens: this.#tokens.list(context.get("user").id) }),
    );

    this.#app.post(TOKENS_PATH, async (context) => {
      const body = await Requests.jsonBody(context);
      // Before the token is made, which nobody would see if this failed after it.
      const { fingerprint, names } = this.#certificate();
      const made = new Noting(this.#auth).noted(context, "tokenMade", () =>
        this.#tokens.create(
          context.get("user").id,
          Requests.optionalField(body, "name") ?? "",
          TokenRoutes.#scopesField(body),
          TokenRoutes.#daysField(body),
        ),
      );
      return context.json({ ...made, fingerprint, names });
    });

    this.#app.post(`${TOKENS_PATH}/rotate`, async (context) => {
      const id = Requests.stringField(await Requests.jsonBody(context), "id");
      const { fingerprint, names } = this.#certificate();
      const secret = new Noting(this.#auth).noted(context, "tokenMade", () =>
        this.#tokens.rotate(context.get("user").id, id),
      );
      return context.json({ id, secret, fingerprint, names });
    });

    this.#app.post(`${TOKENS_PATH}/revoke`, async (context) => {
      const id = Requests.stringField(await Requests.jsonBody(context), "id");
      this.#tokens.revoke(context.get("user").id, id);
      return context.json({ revoked: true });
    });
  }

  /** Read what a token is to be allowed, which is checked where it is made. */
  static #scopesField(body: unknown): unknown {
    return typeof body === "object" && body !== null && "scopes" in body
      ? body.scopes
      : undefined;
  }

  /** Read how many days a token is to work: null when it goes on, undefined when it is not said. */
  static #daysField(body: unknown): number | null | undefined {
    const days =
      typeof body === "object" && body !== null && "days" in body
        ? body.days
        : undefined;
    if (days !== undefined && days !== null && typeof days !== "number") {
      throw new HttpError(400, "badRequest", "Send days as a number");
    }
    return days;
  }
}
