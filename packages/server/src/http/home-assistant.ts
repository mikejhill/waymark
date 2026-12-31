/** @file Running inside Home Assistant: its proxy says who is signed in there, and nobody else gets through. */

import type { Context } from "hono";

import {
  Networks,
  type AuthService,
  type HomeAssistantUser,
  type SignedIn,
} from "../auth/index.ts";
import { HttpError } from "../shared/errors.ts";
import type { Identity } from "./identity.ts";
import { PEOPLE_PATH } from "./paths.ts";
import { Requests, type App, type AppContext } from "./request.ts";
import type { SessionCookies } from "./session-cookies.ts";

/** Reads what Home Assistant's proxy adds to a request. */
export class HomeAssistantProxy {
  /** The network Home Assistant's own parts are on; the first address outside it is the person's. */
  static readonly #ownNetwork = /^172\.30\.3[23]\./;

  /** The path Waymark is under, without a slash at the end; empty when the proxy does not say. */
  static pathOf(context: Context): string {
    const path = context.req.header("x-ingress-path") ?? "";
    return /^(?:\/[\w-]+)+$/.test(path) ? path : "";
  }

  /** Who is signed in to Home Assistant, or null when it does not say. */
  static userOf(context: Context): HomeAssistantUser | null {
    const id = context.req.header("x-remote-user-id") ?? "";
    const shown = context.req.header("x-remote-user-display-name");
    return /^[\w-]{1,64}$/.test(id)
      ? {
          id,
          name: HomeAssistantProxy.#text(
            shown ?? context.req.header("x-remote-user-name") ?? "",
          ),
          isShown: shown !== undefined,
        }
      : null;
  }

  /** Where the person is, which Home Assistant's own proxies each add to. */
  static addressOf(context: Context): string {
    const parts = (context.req.header("x-forwarded-for") ?? "")
      .split(",")
      .map((part) => Networks.plain(part));
    return (
      parts.findLast(
        (part) => part !== "" && !HomeAssistantProxy.#ownNetwork.test(part),
      ) ?? "unknown"
    );
  }

  /** Headers arrive byte for byte, so names in UTF-8 have to be put together again. */
  static #text(value: string): string {
    return Buffer.from(value, "latin1").toString("utf8");
  }
}

/** Takes requests from Home Assistant's proxy only, whose word on who is asking counts. */
export class HomeAssistantDoor {
  /** What needs a password, or gives one, and so has no meaning here. */
  static readonly #closed = [
    "/api/setup",
    "/api/join",
    "/api/join/*",
    "/api/sign-in",
    "/api/sign-in/*",
    "/api/sign-out",
    "/api/reset",
    "/api/reset/*",
    "/api/account/confirm",
    "/api/account/password",
    "/api/account/two-step/*",
    "/api/account/recovery-email/*",
    `${PEOPLE_PATH}/invite`,
    `${PEOPLE_PATH}/reset`,
    `${PEOPLE_PATH}/two-step-off`,
  ] as const;

  readonly #app: App;
  readonly #proxy: string;

  constructor(app: App, proxy: string) {
    this.#app = app;
    this.#proxy = proxy;
  }

  /** Close every way in but the proxy, before any route is reached. */
  add(): void {
    this.#app.use("*", async (context: AppContext, next) => {
      const from = Requests.connectionOf(context);
      const isHealthCheck =
        context.req.path === "/api/health" &&
        (from === "127.0.0.1" || from === "::1");
      if (from !== this.#proxy && !isHealthCheck) {
        throw new HttpError(
          403,
          "forbidden",
          "Open Waymark from Home Assistant",
        );
      }
      await next();
    });
    for (const path of HomeAssistantDoor.#closed) {
      this.#app.all(path, () => {
        throw new HttpError(
          404,
          "notFound",
          "Home Assistant signs people in here",
        );
      });
    }
  }
}

/** Goes by whom Home Assistant says is asking; the session is for what belongs to a device. */
export class HomeAssistantIdentity implements Identity {
  readonly hasPasswords = false;
  readonly #auth: AuthService;
  readonly #cookies: SessionCookies;

  constructor(auth: AuthService, cookies: SessionCookies) {
    this.#auth = auth;
    this.#cookies = cookies;
  }

  /** Whose session it is, if that is who is signed in to Home Assistant now. */
  find(context: AppContext): SignedIn | null {
    const person = HomeAssistantProxy.userOf(context);
    const userId =
      person === null ? null : this.#auth.homeAssistant.accountOf(person.id);
    return userId === null
      ? null
      : this.#auth.authenticate(
          this.#cookies.read(context),
          context.get("place"),
          userId,
        );
  }

  /** The same, but whoever has no session gets one, and an account with it the first time. */
  open(context: AppContext): SignedIn | null {
    const found = this.find(context);
    if (found !== null) {
      return found;
    }
    const person = HomeAssistantProxy.userOf(context);
    if (person === null) {
      throw new HttpError(
        403,
        "forbidden",
        "Home Assistant did not say who you are. Reload the page, or sign in to it again.",
      );
    }
    const place = context.get("place");
    const session = this.#auth.homeAssistant.begin(person, place);
    this.#cookies.set(context, session);
    return this.#auth.authenticate(session.token, place);
  }
}
