/** @file Tests for renewing Home Assistant's session from a page of Waymark's own. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { HomeAssistantSession } from "../../src/sync/home-assistant-session.ts";

/** Home Assistant's side of a connection. */
class FakeSocket extends EventTarget {
  readonly sent: unknown[] = [];
  readonly url: string;
  readonly close = vi.fn();
  readonly #answers: readonly object[];

  constructor(url: string, answers: readonly object[]) {
    super();
    this.url = url;
    this.#answers = answers;
    queueMicrotask(() => {
      this.#answer();
    });
  }

  /** Take a message, and answer it. */
  send(text: string): void {
    this.sent.push(JSON.parse(text));
    this.#answer();
  }

  /** Say the next thing, or hang up. */
  #answer(): void {
    const next = this.#answers[this.sent.length];
    this.dispatchEvent(
      next === undefined
        ? new Event("close")
        : new MessageEvent("message", { data: JSON.stringify(next) }),
    );
  }
}

/** A browser that someone signed in to Home Assistant with. */
class Browser {
  static readonly #granted = [
    { type: "auth_required" },
    { type: "auth_ok" },
    { type: "result", result: { session: "new" } },
  ];

  kept: string | null = Browser.signIn("r1");
  answers: readonly object[] = Browser.#granted;
  readonly cookies: string[] = [];
  readonly sockets: FakeSocket[] = [];
  readonly fetch = vi.fn<typeof fetch>(async () =>
    Promise.resolve(Response.json({ ["access_token"]: "a1" })),
  );

  /** What Home Assistant keeps in the browser. */
  static signIn(refresh: string, hassUrl = "https://ha.test"): string {
    return JSON.stringify({
      ["refresh_token"]: refresh,
      clientId: "https://ha.test/",
      hassUrl,
    });
  }

  /** What Waymark uses in it. */
  session(): HomeAssistantSession {
    return new HomeAssistantSession({
      origin: "https://ha.test",
      storage: { getItem: () => this.kept },
      fetch: this.fetch,
      connect: (url) => {
        const socket = new FakeSocket(url, this.answers);
        this.sockets.push(socket);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- this is all of it that is used
        return socket as unknown as WebSocket;
      },
      setCookie: (cookie) => {
        this.cookies.push(cookie);
      },
    });
  }
}

describe("HomeAssistantSession", () => {
  let browser: Browser;

  beforeEach(() => {
    browser = new Browser();
  });

  it("asks for a session of this app's, and has the browser send it", async () => {
    expect(await browser.session().renew("1a2b_waymark")).toBe(true);
    const [address, request] = browser.fetch.mock.calls[0] ?? [];
    expect(address).toBe("/auth/token");
    expect(request?.body).toStrictEqual(
      new URLSearchParams(
        "grant_type=refresh_token&refresh_token=r1&client_id=https%3A%2F%2Fha.test%2F",
      ),
    );
    const [socket] = browser.sockets;
    expect(socket?.url).toBe("wss://ha.test/api/websocket");
    expect(socket?.sent).toStrictEqual([
      { type: "auth", ["access_token"]: "a1" },
      { id: 1, type: "supervisor/ingress/session", slug: "1a2b_waymark" },
    ]);
    expect(socket?.close).toHaveBeenCalledOnce();
    expect(browser.cookies).toStrictEqual([
      "ingress_session=new;path=/api/hassio_ingress/;SameSite=Strict;Secure",
    ]);
  });

  it.each([
    ["nobody is signed in", null],
    ["what is kept cannot be read", "{"],
    ["it is for another address", Browser.signIn("r1", "https://other.test")],
  ])("asks for nothing when %s", async (_why, kept) => {
    browser.kept = kept;
    expect(await browser.session().renew("x_waymark")).toBe(false);
    expect(browser.fetch).not.toHaveBeenCalled();
  });

  it("never sends again what was refused, as that gets an address banned", async () => {
    browser.fetch.mockResolvedValueOnce(new Response("{}", { status: 400 }));
    const session = browser.session();
    expect(await session.renew("x_waymark")).toBe(false);
    expect(await session.renew("x_waymark")).toBe(false);
    expect(browser.fetch).toHaveBeenCalledOnce();
    // Signed in again, in another tab.
    browser.kept = Browser.signIn("r2");
    expect(await session.renew("x_waymark")).toBe(true);
  });

  it.each([
    ["is out of reach", async () => Promise.reject(new TypeError("offline"))],
    [
      "is starting",
      async () => Promise.resolve(new Response("", { status: 502 })),
    ],
  ])("tries again after Home Assistant %s", async (_why, answer) => {
    browser.fetch.mockImplementationOnce(answer);
    const session = browser.session();
    expect(await session.renew("x_waymark")).toBe(false);
    expect(await session.renew("x_waymark")).toBe(true);
  });

  it.each([
    ["hangs up", [{ type: "auth_required" }]],
    [
      "refuses the app",
      [
        { type: "auth_required" },
        { type: "auth_ok" },
        { type: "result", success: false },
      ],
    ],
    [
      "answers something else",
      [
        { type: "auth_required" },
        { type: "auth_ok" },
        { type: "result", result: { session: "x; path=/" } },
      ],
    ],
  ])("sets nothing when Home Assistant %s", async (_why, answers) => {
    browser.answers = answers;
    expect(await browser.session().renew("x_waymark")).toBe(false);
    expect(browser.cookies).toStrictEqual([]);
  });

  it("does not repeat access that is refused", async () => {
    browser.answers = [{ type: "auth_required" }, { type: "auth_invalid" }];
    const session = browser.session();
    expect(await session.renew("x_waymark")).toBe(false);
    expect(await session.renew("x_waymark")).toBe(false);
    expect(browser.sockets).toHaveLength(1);
  });
});
