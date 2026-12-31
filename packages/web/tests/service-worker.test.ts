/** @file Tests for the service worker's copy of the app: it always opens, whatever an update does (P3). */

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  AppShell,
  type AppShellDependencies,
} from "../src/service-worker/app-shell.ts";
import { PushedMessages } from "../src/service-worker/pushed-messages.ts";
import { WorkerEvents } from "../src/service-worker/worker-events.ts";

/** An event a service worker gets, and what it was given for it. */
interface Handled {
  readonly answer: Promise<Response> | undefined;
  readonly done: Promise<unknown>;
}

/** An open tab, as the worker sees it. */
interface Tab {
  readonly focused: boolean;
  readonly focus: () => Promise<void>;
  readonly postMessage: (message: unknown) => void;
}

/** A browser around the worker: its caches, its tabs, and a network that can be changed. */
class Browser {
  readonly files = new Map<string, Response>();
  /** The names of its caches. */
  readonly cacheNames = new Set(["waymark-shell-v1", "someone-elses"]);
  tabs: readonly Tab[] = [];
  readonly opened: string[] = [];
  readonly notified: { readonly title: string; readonly options: unknown }[] =
    [];
  network: (path: string) => Promise<Response>;
  readonly #handlers = new Map<string, (event: object) => void>();

  /** Open it, with Waymark at the root of a host or under a path. */
  constructor(root = "") {
    this.network = async () => Promise.reject(new TypeError("offline"));
    const shell = new AppShell({
      root,
      caches: this.#caches(),
      locks: Browser.#locks(),
      fetch: async (request) => this.network(Pages.pathOf(request)),
    });
    const scope = this.#scope();
    new WorkerEvents(scope, shell, new PushedMessages(scope), root).listen();
  }

  /** Locks that let one in at a time. */
  static #locks(): AppShellDependencies["locks"] {
    let turn: Promise<unknown> = Promise.resolve();
    const locks = {
      request: async (_name: string, work: () => Promise<unknown>) => {
        turn = turn.then(work, work);
        return turn;
      },
    };
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the worker asks for a lock in this one way
    return locks as AppShellDependencies["locks"];
  }

  /** What the worker reaches through its global scope. */
  #scope(): ServiceWorkerGlobalScope {
    const scope = {
      addEventListener: (type: string, handler: (event: object) => void) => {
        this.#handlers.set(type, handler);
      },
      location: { origin: Pages.origin },
      skipWaiting: async () => Promise.resolve(),
      clients: {
        claim: async () => Promise.resolve(),
        matchAll: async () => Promise.resolve(this.tabs),
        openWindow: async (url: string) => {
          this.opened.push(url);
          return Promise.resolve(null);
        },
      },
      registration: {
        showNotification: async (title: string, options: unknown) => {
          this.notified.push({ title, options });
          return Promise.resolve();
        },
      },
    };
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- this is all of it that the worker uses
    return scope as unknown as ServiceWorkerGlobalScope;
  }

  /** One cache, whatever its name. */
  #caches(): AppShellDependencies["caches"] {
    const cache = {
      match: async (request: string | { url: string }) =>
        Promise.resolve(this.files.get(Pages.pathOf(request))?.clone()),
      put: async (request: string, response: Response) => {
        this.files.set(Pages.pathOf(request), response);
        return Promise.resolve();
      },
      keys: async () =>
        Promise.resolve(
          [...this.files.keys()].map((file) => ({
            url: `${Pages.origin}${file}`,
          })),
        ),
      delete: async (request: { url: string }) =>
        Promise.resolve(this.files.delete(Pages.pathOf(request))),
    };
    return {
      open: async (name) => {
        this.cacheNames.add(name);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- this is all of it that the worker uses
        return Promise.resolve(cache as unknown as Cache);
      },
      keys: async () => Promise.resolve([...this.cacheNames]),
      delete: async (name) => Promise.resolve(this.cacheNames.delete(name)),
    };
  }

  /** Give the worker an event. */
  #handle(type: string, event: object): Handled {
    const waits: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    this.#handlers.get(type)?.({
      ...event,
      waitUntil: (work: Promise<unknown>) => {
        waits.push(work);
      },
      respondWith: (response: Promise<Response>) => {
        answer = response;
      },
    });
    return {
      get answer() {
        return answer;
      },
      get done() {
        return Promise.allSettled(waits);
      },
    };
  }

  /** Take over from an earlier version. */
  async activate(): Promise<void> {
    await this.#handle("activate", {}).done;
  }

  /** Push what the server sent. */
  async push(text: string | null): Promise<void> {
    await this.#handle("push", {
      data: text === null ? null : { text: () => text },
    }).done;
  }

  /** Press a notification. */
  async press(data: unknown): Promise<void> {
    await this.#handle("notificationclick", {
      notification: { close: () => undefined, data },
    }).done;
  }

  /** Whether the worker answers a request, or leaves it to the browser. */
  answers(request: {
    readonly method: string;
    readonly mode: string;
    readonly url: string;
  }): boolean {
    return this.#handle("fetch", { request }).answer !== undefined;
  }

  /** Have the page ask for the newest version. */
  async refresh(): Promise<void> {
    await this.#handle("message", { data: "refresh" }).done;
  }

  /** Install the worker. */
  async install(): Promise<void> {
    await this.#handle("install", {}).done;
  }

  /** The text of a built file, as a page asks for it. */
  async script(version: string): Promise<string> {
    const { answer } = this.#handle("fetch", {
      request: {
        method: "GET",
        mode: "cors",
        url: `${Pages.origin}/assets/${version}.js`,
      },
    });
    return (await answer)?.text() ?? "";
  }

  /** Open the app; the text of the page that is shown. */
  async open(root = ""): Promise<string> {
    const handled = this.#handle("fetch", {
      request: {
        method: "GET",
        mode: "navigate",
        url: `${Pages.origin}${root}/`,
      },
    });
    const response = await handled.answer;
    return (await response?.text()) ?? "";
  }
}

/** Makes the answers of a server, and reads what was asked. */
class Pages {
  static readonly origin = "https://waymark.test";

  /** The page of a version, built from one script. */
  static pageOf(version: string): string {
    return `<title>Waymark</title><script src="/assets/${version}.js"></script>`;
  }

  /** The path of a request, however it is given. */
  static pathOf(request: string | { readonly url: string }): string {
    return new URL(
      typeof request === "string" ? request : request.url,
      Pages.origin,
    ).pathname;
  }

  /** A server with one version, whose files can be out of reach. */
  static serving(
    version: string,
    hasFiles = true,
  ): (path: string) => Promise<Response> {
    return async (file) =>
      file === "/"
        ? Promise.resolve(new Response(Pages.pageOf(version)))
        : hasFiles
          ? Promise.resolve(new Response(`script ${file}`))
          : Promise.reject(new TypeError("offline"));
  }
}

describe("the app on the device", () => {
  let browser: Browser;

  beforeEach(async () => {
    browser = new Browser();
    browser.network = Pages.serving("a");
    await browser.install();
  });

  it("opens without a connection, from the first visit on", async () => {
    browser.network = async () => Promise.reject(new TypeError("offline"));
    expect(await browser.open()).toBe(Pages.pageOf("a"));
    expect([...browser.files.keys()]).toStrictEqual(["/assets/a.js", "/"]);
  });

  it("changes to a new version once all of it is here", async () => {
    browser.network = Pages.serving("b", false);
    expect(await browser.open()).toBe(Pages.pageOf("a"));
    browser.network = Pages.serving("b");
    expect(await browser.open()).toBe(Pages.pageOf("b"));
    // A tab may still be opening the version before.
    expect(await browser.script("a")).toBe("script /assets/a.js");
    // The same version once more removes nothing that tab needs.
    await browser.open();
    expect(browser.files.has("/assets/a.js")).toBe(true);
    browser.network = Pages.serving("c");
    await browser.open();
    expect(new Set(browser.files.keys())).toStrictEqual(
      new Set(["/", "/assets/b.js", "/assets/c.js"]),
    );
  });

  it("stays when a proxy answers, with an error or a page of its own", async () => {
    browser.network = async () =>
      Promise.resolve(new Response("Bad gateway", { status: 502 }));
    expect(await browser.open()).toBe(Pages.pageOf("a"));
    browser.network = async () =>
      Promise.resolve(new Response("Please sign in"));
    expect(await browser.open()).toBe("Please sign in");
    browser.network = async () => Promise.reject(new TypeError("offline"));
    expect(await browser.open()).toBe(Pages.pageOf("a"));
  });

  it("lets a proxy ask for a password", async () => {
    browser.network = async () =>
      Promise.resolve(new Response("Who are you?", { status: 401 }));
    expect(await browser.open()).toBe("Who are you?");
  });

  it("takes no page of a proxy's for a script", async () => {
    browser.network = async (file) =>
      Promise.resolve(
        file === "/"
          ? new Response(Pages.pageOf("b"))
          : new Response("Please sign in", {
              headers: { "content-type": "text/html" },
            }),
      );
    expect(await browser.open()).toBe(Pages.pageOf("a"));
    expect(await browser.script("a")).toBe("script /assets/a.js");
  });

  it("does not wait for a page that stops halfway", async () => {
    vi.useFakeTimers();
    try {
      const stalled = new ReadableStream({
        start: (controller) => {
          controller.enqueue(new TextEncoder().encode("<title>"));
        },
      });
      browser.network = async () => Promise.resolve(new Response(stalled));
      const shown = browser.open();
      await vi.advanceTimersByTimeAsync(4000);
      expect(await shown).toBe(Pages.pageOf("a"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("removes what earlier versions kept, and nothing of others", async () => {
    await browser.activate();
    expect([...browser.cacheNames].sort()).toStrictEqual([
      "someone-elses",
      "waymark-shell-v2",
    ]);
  });

  it.each([
    ["the server's data", "GET", "cors", "/api/session"],
    ["a calendar feed", "GET", "navigate", "/feeds/x.ics"],
    ["what is sent", "POST", "cors", "/assets/a.js"],
  ])("leaves %s to the browser", (_what, method, mode, path) => {
    const url = `${Pages.origin}${path}`;
    expect(browser.answers({ method, mode, url })).toBe(false);
  });

  it("leaves other sites to the browser", () => {
    const url = "https://elsewhere.test/assets/a.js";
    expect(browser.answers({ method: "GET", mode: "cors", url })).toBe(false);
  });

  it("goes to the network when the browser made room, and keeps the page again", async () => {
    browser.files.clear();
    expect(await browser.open()).toBe(Pages.pageOf("a"));
    await vi.waitFor(() => {
      expect(browser.files.has("/")).toBe(true);
    });
  });
});

describe("the app on the device, under a path of Home Assistant's", () => {
  const root = "/api/hassio_ingress/a-B_9";
  const page = `<title>Waymark</title><link href="${root}/icon.svg"><script src="${root}/assets/a.js"></script>`;
  let browser: Browser;

  beforeEach(async () => {
    browser = new Browser(root);
    browser.network = async (file) =>
      Promise.resolve(new Response(file === `${root}/` ? page : "script"));
    await browser.install();
  });

  it("opens after Home Assistant's session has ended", async () => {
    expect([...browser.files.keys()]).toStrictEqual([
      `${root}/assets/a.js`,
      `${root}/`,
    ]);
    browser.network = async () =>
      Promise.resolve(new Response("401: Unauthorized", { status: 401 }));
    expect(await browser.open(root)).toBe(page);
  });

  it("has the newest version for the next time, once the session is back", async () => {
    const newer = page.replace("a.js", "b.js");
    browser.files.set("/api/hassio_ingress/other/", new Response("other"));
    browser.network = async (file) =>
      Promise.resolve(new Response(file === `${root}/` ? newer : "script"));
    await browser.refresh();
    browser.network = async () => Promise.reject(new TypeError("offline"));
    expect(await browser.open(root)).toBe(newer);
    // Another Waymark at the same address keeps its own.
    expect(browser.files.has("/api/hassio_ingress/other/")).toBe(true);
  });

  it("leaves Home Assistant's own pages alone", () => {
    const url = `${Pages.origin}/`;
    expect(browser.answers({ method: "GET", mode: "navigate", url })).toBe(
      false,
    );
  });
});

describe("messages while Waymark is closed", () => {
  const reminder = {
    title: "Water the plants",
    body: "Due at 9:00",
    tag: "reminder-1",
    taskId: "t/1",
  };

  it("shows one, unless someone is looking at Waymark", async () => {
    const browser = new Browser();
    await browser.push(JSON.stringify(reminder));
    expect(browser.notified).toStrictEqual([
      {
        title: "Water the plants",
        options: {
          body: "Due at 9:00",
          tag: "reminder-1",
          icon: "/icon-192.png",
          data: { taskId: "t/1" },
        },
      },
    ]);
    browser.tabs = [
      {
        focused: true,
        focus: async () => Promise.resolve(),
        postMessage: vi.fn(),
      },
    ];
    await browser.push(JSON.stringify(reminder));
    expect(browser.notified).toHaveLength(1);
    await browser.push(JSON.stringify({ ...reminder, tag: "test" }));
    expect(browser.notified).toHaveLength(2);
  });

  it.each([null, "?", '"text"', "null", "{}"])(
    "shows something even for %s",
    async (text) => {
      const browser = new Browser();
      await browser.push(text);
      expect(browser.notified).toMatchObject([
        { title: "Waymark", options: { data: { taskId: null } } },
      ]);
    },
  );

  it("opens Waymark at the task, or tells the tab that is open", async () => {
    const browser = new Browser();
    await browser.press({ taskId: "t/1" });
    await browser.press(null);
    expect(browser.opened).toStrictEqual(["/?task=t%2F1", "/"]);
    const postMessage = vi.fn();
    const focus = vi.fn(async () => Promise.resolve());
    browser.tabs = [{ focused: false, focus, postMessage }];
    await browser.press({ taskId: "t/1" });
    await browser.press(null);
    expect(focus).toHaveBeenCalledTimes(2);
    expect(postMessage.mock.calls).toStrictEqual([[{ openTask: "t/1" }]]);
    expect(browser.opened).toHaveLength(2);
  });
});
