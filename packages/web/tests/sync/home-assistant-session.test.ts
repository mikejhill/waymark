/** @file Tests for renewing Home Assistant's session from a page of Waymark's own. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

  readonly storage = new Map([["hassTokens", Browser.signIn("r1")]]);
  answers: readonly object[] = Browser.#granted;
  readonly cookies: string[] = [];
  readonly sockets: FakeSocket[] = [];
  #queue: Promise<unknown> = Promise.resolve();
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

  /** Have the page run in it. */
  open(): void {
    vi.stubGlobal("window", { location: { origin: "https://ha.test" } });
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => this.storage.get(key) ?? null,
      setItem: (key: string, value: string) => this.storage.set(key, value),
    });
  }

  /** What Waymark uses in it. */
  session(): HomeAssistantSession {
    return new HomeAssistantSession({
      origin: "https://ha.test",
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
      alone: async (work) => {
        const mine = this.#queue.then(work);
        this.#queue = mine;
        return mine;
      },
    });
  }
}

describe("HomeAssistantSession", () => {
  let browser: Browser;

  beforeEach(() => {
    browser = new Browser();
    browser.open();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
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
    ["nobody is signed in", ""],
    ["what is kept cannot be read", "{"],
    ["it is for another address", Browser.signIn("r1", "https://other.test")],
  ])("asks for nothing when %s", async (_why, kept) => {
    browser.storage.set("hassTokens", kept);
    expect(await browser.session().renew("x_waymark")).toBe(false);
    expect(browser.fetch).not.toHaveBeenCalled();
  });

  it("never sends again what was refused, as that gets an address banned", async () => {
    browser.fetch.mockResolvedValueOnce(new Response("{}", { status: 400 }));
    const session = browser.session();
    expect(await session.renew("x_waymark")).toBe(false);
    expect(await session.renew("x_waymark")).toBe(false);
    // Nor does another tab.
    expect(await browser.session().renew("x_waymark")).toBe(false);
    expect(browser.fetch).toHaveBeenCalledOnce();
    // Signed in again, in another tab.
    browser.storage.set("hassTokens", Browser.signIn("r2"));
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

  it("leaves the session alone when someone else signed in meanwhile", async () => {
    browser.fetch.mockImplementationOnce(async () => {
      browser.storage.set("hassTokens", Browser.signIn("r2"));
      return Promise.resolve(Response.json({ ["access_token"]: "a1" }));
    });
    expect(await browser.session().renew("x_waymark")).toBe(false);
    expect(browser.cookies).toStrictEqual([]);
  });

  it("tries again later after a refusal that can be about the place, from one tab only", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    browser.fetch.mockResolvedValueOnce(new Response("{}", { status: 403 }));
    const tabs = [browser.session(), browser.session(), browser.session()];
    expect(
      await Promise.all(tabs.map(async (tab) => tab.renew("x_waymark"))),
    ).toStrictEqual([false, false, false]);
    expect(browser.fetch).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(600_000);
    for (const tab of tabs) {
      expect(await tab.renew("x_waymark")).toBe(true);
    }
  });
});
