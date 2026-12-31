/**
 * @file Renews Home Assistant's session for the page it gives Waymark. Inside Home Assistant its own
 * page does that. A session ends 15 minutes after its last use, such as when a phone was asleep.
 */

import {
  HomeAssistantSignIn,
  type KeptSignIn,
} from "../shared/home-assistant-sign-in.ts";
import { JsonText } from "../shared/json-text.ts";

/** What renewing needs from the browser. */
export interface HomeAssistantBrowser {
  readonly origin: string;
  readonly fetch: typeof fetch;
  readonly connect: (url: string) => WebSocket;
  readonly setCookie: (cookie: string) => void;
  /** Do something while no other tab does. */
  readonly alone: (work: () => Promise<boolean>) => Promise<boolean>;
}

/** Asks Home Assistant for a new session, with the sign-in it keeps in this browser. */
export class HomeAssistantSession {
  /** How long each step may take. */
  static readonly #patienceMs = 10_000;
  /** How long a refused sign-in is left alone. Home Assistant can ban an address that goes on trying. */
  static readonly #pauseMs = 600_000;

  readonly #browser: HomeAssistantBrowser;
  /** The sign-in that got nothing here, and until when to leave it alone, should the storage be full. */
  #refused: { readonly mark: string; readonly until: number } | null = null;

  constructor(browser: HomeAssistantBrowser) {
    this.#browser = browser;
  }

  /** The one for this page. */
  static ofPage(): HomeAssistantSession {
    return new HomeAssistantSession({
      origin: window.location.origin,
      fetch: async (input, init) => fetch(input, init),
      connect: (url) => new WebSocket(url),
      setCookie: (cookie) => {
        document.cookie = cookie;
      },
      // Browsers have locks on a secure address only.
      alone: async (work) =>
        "locks" in navigator
          ? navigator.locks.request("waymark.homeAssistant", work)
          : work(),
    });
  }

  /**
   * Get a new session for an app, and have the browser send it from now on.
   * @param app - What Home Assistant calls the app.
   * @returns Whether there is one; not when nobody is signed in to Home Assistant here.
   */
  async renew(app: string): Promise<boolean> {
    // One tab at a time, for the others to learn of a refusal before they ask too.
    return this.#browser.alone(async () => this.#renew(app));
  }

  /** Who is signed in, unless Home Assistant refused that lately. */
  #usable(): KeptSignIn | null {
    const kept = HomeAssistantSignIn.read();
    return kept === null ||
      (this.#refused?.mark === kept.mark && Date.now() < this.#refused.until) ||
      HomeAssistantSignIn.isPaused(kept)
      ? null
      : kept;
  }

  /** The same, with no other tab at it. */
  async #renew(app: string): Promise<boolean> {
    const kept = this.#usable();
    if (kept === null) {
      return false;
    }
    try {
      const access = await this.#access(kept);
      const session =
        access === null ? null : await this.#ask(access, kept, app);
      if (session === null || !/^[\w-]+$/.test(session)) {
        return false;
      }
      if (HomeAssistantSignIn.read()?.mark !== kept.mark) {
        // Someone else signed in meanwhile, whose session this would end.
        return false;
      }
      const secure = this.#browser.origin.startsWith("https:") ? ";Secure" : "";
      this.#browser.setCookie(
        `ingress_session=${session};path=/api/hassio_ingress/;SameSite=Strict${secure}`,
      );
      HomeAssistantSignIn.noteSession(kept);
      return true;
    } catch {
      // Out of reach; the next request tries again.
      return false;
    }
  }

  /** Get what opens a connection, for a short while; null when Home Assistant refuses. */
  async #access(kept: KeptSignIn): Promise<string | null> {
    const response = await this.#browser.fetch("/auth/token", {
      method: "POST",
      // The sign-in is for Home Assistant, and for nobody it points to.
      redirect: "error",
      body: new URLSearchParams([
        ["grant_type", "refresh_token"],
        ["refresh_token", kept.refreshToken],
        ["client_id", kept.clientId],
      ]),
      signal: AbortSignal.timeout(HomeAssistantSession.#patienceMs),
    });
    if (response.status >= 400 && response.status < 500) {
      this.#leaveAlone(kept);
    }
    if (response.status === 400) {
      // It has ended for good. Other refusals can be about where the person is.
      HomeAssistantSignIn.noteRefused(kept);
    }
    return response.ok
      ? JsonText.at(await response.text(), "access_token")
      : null;
  }

  /** Do not send a sign-in again that was refused: not from this page, nor soon from another. */
  #leaveAlone(kept: KeptSignIn): void {
    const until = Date.now() + HomeAssistantSession.#pauseMs;
    this.#refused = { mark: kept.mark, until };
    HomeAssistantSignIn.pause(kept, until);
  }

  /** Ask for the session over a connection of its own; null when there is none to be had. */
  async #ask(
    access: string,
    kept: KeptSignIn,
    app: string,
  ): Promise<string | null> {
    const socket = this.#browser.connect(
      `${this.#browser.origin.replace(/^http/, "ws")}/api/websocket`,
    );
    try {
      return await new Promise((resolve) => {
        const giveUp = (): void => {
          resolve(null);
        };
        setTimeout(giveUp, HomeAssistantSession.#patienceMs);
        socket.addEventListener("close", giveUp);
        socket.addEventListener("message", ({ data }) => {
          const text = String(data);
          const type = JsonText.at(text, "type");
          if (type === "auth_required") {
            socket.send(
              JSON.stringify({ type: "auth", ["access_token"]: access }),
            );
          } else if (type === "auth_ok") {
            socket.send(
              JSON.stringify({
                id: 1,
                type: "supervisor/ingress/session",
                slug: app,
              }),
            );
          } else {
            if (type === "auth_invalid") {
              this.#leaveAlone(kept);
            }
            resolve(JsonText.at(text, "result", "session"));
          }
        });
      });
    } finally {
      socket.close();
    }
  }
}
