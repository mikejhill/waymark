/**
 * @file Renews Home Assistant's session for the page it gives Waymark. Inside Home Assistant its own
 * page does that. A session ends 15 minutes after its last use, such as when a phone was asleep.
 */

/** What renewing needs from the browser. */
export interface HomeAssistantBrowser {
  readonly origin: string;
  readonly storage: Pick<Storage, "getItem">;
  readonly fetch: typeof fetch;
  readonly connect: (url: string) => WebSocket;
  readonly setCookie: (cookie: string) => void;
}

/** The sign-in Home Assistant keeps in this browser. */
interface KeptSignIn {
  readonly refreshToken: string;
  readonly clientId: string;
}

/** Asks Home Assistant for a new session, with the sign-in it keeps in this browser. */
export class HomeAssistantSession {
  /** How long each step may take. */
  static readonly #patienceMs = 10_000;

  readonly #browser: HomeAssistantBrowser;
  /** What Home Assistant refused. It bans addresses that send such a thing again and again. */
  #refused: string | null = null;

  constructor(browser: HomeAssistantBrowser) {
    this.#browser = browser;
  }

  /** The one for this page. */
  static ofPage(): HomeAssistantSession {
    return new HomeAssistantSession({
      origin: window.location.origin,
      storage: localStorage,
      fetch: async (input, init) => fetch(input, init),
      connect: (url) => new WebSocket(url),
      setCookie: (cookie) => {
        document.cookie = cookie;
      },
    });
  }

  /** A text among the values of some JSON, or null when it is not there. */
  static #textIn(json: string, ...names: readonly string[]): string | null {
    let value: unknown;
    try {
      value = JSON.parse(json);
    } catch {
      return null;
    }
    for (const name of names) {
      if (typeof value !== "object" || value === null) {
        return null;
      }
      value = Reflect.get(value, name);
    }
    return typeof value === "string" ? value : null;
  }

  /**
   * Get a new session for an app, and have the browser send it from now on.
   * @param app - What Home Assistant calls the app.
   * @returns Whether there is one; not when nobody is signed in to Home Assistant here.
   */
  async renew(app: string): Promise<boolean> {
    const kept = this.#kept();
    if (kept === null || kept.refreshToken === this.#refused) {
      return false;
    }
    try {
      const access = await this.#access(kept);
      const session =
        access === null ? null : await this.#ask(access, kept, app);
      if (session === null || !/^[\w-]+$/.test(session)) {
        return false;
      }
      const secure = this.#browser.origin.startsWith("https:") ? ";Secure" : "";
      this.#browser.setCookie(
        `ingress_session=${session};path=/api/hassio_ingress/;SameSite=Strict${secure}`,
      );
      return true;
    } catch {
      // Out of reach; the next request tries again.
      return false;
    }
  }

  /** The sign-in Home Assistant keeps here, if it is for this address. */
  #kept(): KeptSignIn | null {
    const json = this.#browser.storage.getItem("hassTokens") ?? "";
    const refreshToken = HomeAssistantSession.#textIn(json, "refresh_token");
    const clientId = HomeAssistantSession.#textIn(json, "clientId");
    const isHere =
      HomeAssistantSession.#textIn(json, "hassUrl") === this.#browser.origin;
    return refreshToken !== null && clientId !== null && isHere
      ? { refreshToken, clientId }
      : null;
  }

  /** Get what opens a connection, for a short while; null when Home Assistant refuses. */
  async #access({
    refreshToken,
    clientId,
  }: KeptSignIn): Promise<string | null> {
    const response = await this.#browser.fetch("/auth/token", {
      method: "POST",
      body: new URLSearchParams([
        ["grant_type", "refresh_token"],
        ["refresh_token", refreshToken],
        ["client_id", clientId],
      ]),
      signal: AbortSignal.timeout(HomeAssistantSession.#patienceMs),
    });
    if (response.status >= 400 && response.status < 500) {
      this.#refused = refreshToken;
    }
    return response.ok
      ? HomeAssistantSession.#textIn(await response.text(), "access_token")
      : null;
  }

  /** Ask for the session over a connection of its own; null when there is none to be had. */
  async #ask(
    access: string,
    { refreshToken }: KeptSignIn,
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
          const type = HomeAssistantSession.#textIn(text, "type");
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
              this.#refused = refreshToken;
            }
            resolve(HomeAssistantSession.#textIn(text, "result", "session"));
          }
        });
      });
    } finally {
      socket.close();
    }
  }
}
