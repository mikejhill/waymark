/** @file Tests for the service worker's copy of the app: it always opens, whatever an update does (P3). */

import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { beforeEach, describe, expect, it, vi } from "vitest";

/** The worker, as a function of the browser around it. */
const WORKER = vm.compileFunction(
  readFileSync(path.join(import.meta.dirname, "..", "public", "sw.js"), "utf8"),
  ["self", "caches", "navigator", "fetch"],
) as (
  self: object,
  caches: object,
  navigator: object,
  fetch: (request: string | { readonly url: string }) => Promise<Response>,
) => void;
const ORIGIN = "https://waymark.test";

/** The page of a version, built from one script. */
const pageOf = (version: string): string =>
  `<title>Waymark</title><script src="/assets/${version}.js"></script>`;

/** The path of a request, however it is given. */
function pathOf(request: string | { readonly url: string }): string {
  return new URL(typeof request === "string" ? request : request.url, ORIGIN)
    .pathname;
}

/** An event a service worker gets, and what it was given for it. */
interface Handled {
  readonly answer: Promise<Response> | undefined;
  readonly done: Promise<unknown>;
}

/** A browser around the worker: its caches, and a network that can be changed. */
class Browser {
  readonly files = new Map<string, Response>();
  network: (path: string) => Promise<Response> = async () =>
    Promise.reject(new TypeError("offline"));
  readonly #handlers = new Map<string, (event: object) => void>();

  constructor() {
    const cache = {
      match: async (request: string | { url: string }) =>
        Promise.resolve(this.files.get(pathOf(request))?.clone()),
      put: async (request: string, response: Response) => {
        this.files.set(pathOf(request), response);
        return Promise.resolve();
      },
      keys: async () =>
        Promise.resolve(
          [...this.files.keys()].map((file) => ({ url: `${ORIGIN}${file}` })),
        ),
      delete: async (request: { url: string }) =>
        Promise.resolve(this.files.delete(pathOf(request))),
    };
    let turn = Promise.resolve();
    const locks = {
      request: async (_name: string, work: () => Promise<void>) => {
        turn = turn.then(work, work);
        return turn;
      },
    };
    const self = {
      addEventListener: (type: string, handler: (event: object) => void) => {
        this.#handlers.set(type, handler);
      },
      location: { origin: ORIGIN },
      skipWaiting: async () => Promise.resolve(),
    };
    WORKER(
      self,
      { open: async () => Promise.resolve(cache) },
      { locks },
      async (request) => this.network(pathOf(request)),
    );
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
        url: `${ORIGIN}/assets/${version}.js`,
      },
    });
    return (await answer)?.text() ?? "";
  }

  /** Open the app; the text of the page that is shown. */
  async open(): Promise<string> {
    const handled = this.#handle("fetch", {
      request: { method: "GET", mode: "navigate", url: `${ORIGIN}/` },
    });
    const response = await handled.answer;
    return (await response?.text()) ?? "";
  }
}

/** A server with one version, whose files can be out of reach. */
function serving(
  version: string,
  hasFiles = true,
): (path: string) => Promise<Response> {
  return async (file) =>
    file === "/"
      ? Promise.resolve(new Response(pageOf(version)))
      : hasFiles
        ? Promise.resolve(new Response(`script ${file}`))
        : Promise.reject(new TypeError("offline"));
}

describe("the app on the device", () => {
  let browser: Browser;

  beforeEach(async () => {
    browser = new Browser();
    browser.network = serving("a");
    await browser.install();
  });

  it("opens without a connection, from the first visit on", async () => {
    browser.network = async () => Promise.reject(new TypeError("offline"));
    expect(await browser.open()).toBe(pageOf("a"));
    expect([...browser.files.keys()]).toStrictEqual(["/assets/a.js", "/"]);
  });

  it("changes to a new version once all of it is here", async () => {
    browser.network = serving("b", false);
    expect(await browser.open()).toBe(pageOf("a"));
    browser.network = serving("b");
    expect(await browser.open()).toBe(pageOf("b"));
    // A tab may still be opening the version before.
    expect(await browser.script("a")).toBe("script /assets/a.js");
    await browser.open();
    expect(new Set(browser.files.keys())).toStrictEqual(
      new Set(["/", "/assets/b.js"]),
    );
  });

  it("stays when a proxy answers, with an error or a page of its own", async () => {
    browser.network = async () =>
      Promise.resolve(new Response("Bad gateway", { status: 502 }));
    expect(await browser.open()).toBe(pageOf("a"));
    browser.network = async () =>
      Promise.resolve(new Response("Please sign in"));
    expect(await browser.open()).toBe("Please sign in");
    browser.network = async () => Promise.reject(new TypeError("offline"));
    expect(await browser.open()).toBe(pageOf("a"));
  });

  it("takes no page of a proxy's for a script", async () => {
    browser.network = async (file) =>
      Promise.resolve(
        file === "/"
          ? new Response(pageOf("b"))
          : new Response("Please sign in", {
              headers: { "content-type": "text/html" },
            }),
      );
    expect(await browser.open()).toBe(pageOf("a"));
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
      expect(await shown).toBe(pageOf("a"));
    } finally {
      vi.useRealTimers();
    }
  });
});
