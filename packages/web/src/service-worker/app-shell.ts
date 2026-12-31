/**
 * @file The app itself, kept on the device, so that Waymark opens without a connection (P3).
 * The page comes from the network, or from the device when that takes too long or fails; what
 * it is built from is kept with it. The API is never cached: the sync engine handles offline data.
 */

/** What the shell needs from the browser. */
export interface AppShellDependencies {
  /** The path Waymark is under, without a slash at the end; empty at the root. */
  readonly root: string;
  readonly caches: Pick<CacheStorage, "open" | "keys" | "delete">;
  readonly locks: Pick<LockManager, "request">;
  readonly fetch: (
    request: Request | string,
    options?: RequestInit,
  ) => Promise<Response>;
}

/** A page from the network, and whether it is on the device now. */
interface Renewed {
  readonly response: Response;
  readonly isKept: boolean;
}

/** Keeps Waymark's page and all it is built from. */
export class AppShell {
  static readonly #family = "waymark-shell-";
  static readonly #cache = `${AppShell.#family}v2`;
  /** How long the network has before the page that is kept is shown instead. */
  static readonly #patienceMs = 4_000;

  readonly #browser: AppShellDependencies;

  constructor(browser: AppShellDependencies) {
    this.#browser = browser;
  }

  /** The built files a page names, or null when it is not Waymark's, but, say, a proxy's. */
  #filesOf(response: Response, html: string): readonly string[] | null {
    const files = [...html.matchAll(/(?:src|href)="(?<path>\/[^"]+)"/g)]
      .flatMap(({ groups }) => groups?.["path"] ?? [])
      .filter((path) => path.startsWith(`${this.#browser.root}/assets/`));
    const isOurs =
      response.ok &&
      !response.redirected &&
      html.includes("<title>Waymark</title>") &&
      files.length > 0;
    return isOurs ? files : null;
  }

  /** The address of the page. */
  get #page(): string {
    return `${this.#browser.root}/`;
  }

  /**
   * Whether something before the server answered in its place, which is no reason to show nothing:
   * a proxy when the server is down, or Home Assistant when its session has ended. The page has that
   * renewed. Elsewhere, a refusal can be a proxy that asks for a password.
   */
  #isInTheWay({ status }: Response): boolean {
    return status >= 500 || (status === 401 && this.#browser.root !== "");
  }

  /** Keep the app for the first time, or a new version of it. */
  async install(): Promise<void> {
    const { isKept } = await this.#renew(this.#page, { cache: "reload" });
    if (!isKept) {
      throw new Error("Waymark's page could not be read");
    }
  }

  /** Get the newest page for the next time, when the network had none to give this time. */
  async refresh(): Promise<void> {
    await this.#renew(this.#page, { cache: "reload" });
  }

  /** Remove what earlier kinds of this cache kept. */
  async removeEarlier(): Promise<void> {
    const { caches } = this.#browser;
    const earlier = (await caches.keys()).filter(
      (key) => key.startsWith(AppShell.#family) && key !== AppShell.#cache,
    );
    await Promise.all(earlier.map(async (key) => caches.delete(key)));
  }

  /**
   * The page from the network, or the one on the device when the network has none in time.
   * @param request - What the browser asks for.
   * @param goOn - Takes work that goes on after the page is shown.
   */
  async page(
    request: Request,
    goOn: (work: Promise<unknown>) => void,
  ): Promise<Response> {
    const cache = await this.#browser.caches.open(AppShell.#cache);
    const kept = await cache.match(this.#page);
    if (kept === undefined) {
      // The browser made room for something else; keep it again, if there is room now.
      goOn(this.#renew(this.#page).catch(() => undefined));
      return this.#browser.fetch(request);
    }
    const fresh = this.#renew(request).then(
      ({ response }) => (this.#isInTheWay(response) ? kept : response),
      () => kept,
    );
    // One that comes too late is still kept for the next time.
    goOn(fresh);
    const late = new Promise<Response>((resolve) => {
      setTimeout(resolve, AppShell.#patienceMs, kept);
    });
    return Promise.race([fresh, late]);
  }

  /** Something the page is built from: from the device, or else the network. */
  async asset(request: Request): Promise<Response> {
    const cache = await this.#browser.caches.open(AppShell.#cache);
    return (await cache.match(request)) ?? this.#browser.fetch(request);
  }

  /**
   * Get the page from the network, and keep it if it is Waymark's. It is handed on only once
   * all it is built from is here, so that a connection lost halfway leaves no blank page.
   */
  async #renew(
    request: Request | string,
    options?: RequestInit,
  ): Promise<Renewed> {
    const response = await this.#browser.fetch(request, options);
    if (!response.ok) {
      return { response, isKept: false };
    }
    const answer = response.clone();
    const page = response.clone();
    const files = this.#filesOf(response, await response.text());
    if (files !== null) {
      await this.#keep(page, files);
    }
    return { response: answer, isKept: files !== null };
  }

  /**
   * Keep a page with all it is built from. One at a time, so that no version removes another's
   * files. Those of the version before stay too: a tab may just be opening it.
   */
  async #keep(page: Response, files: readonly string[]): Promise<void> {
    await this.#browser.locks.request(AppShell.#cache, async () => {
      const cache = await this.#browser.caches.open(AppShell.#cache);
      const before = await cache.match(this.#page);
      const earlier =
        before === undefined
          ? null
          : this.#filesOf(before, await before.text());
      await Promise.all(
        files.map(async (path) => {
          if ((await cache.match(path)) === undefined) {
            await cache.put(path, await this.#built(path));
          }
        }),
      );
      await cache.put(this.#page, page);
      if (files.every((path) => earlier?.includes(path) === true)) {
        // The same version once more, which says nothing of what tabs have open.
        return;
      }
      const needed = new Set([this.#page, ...files, ...(earlier ?? [])]);
      const old = (await cache.keys()).filter(({ url }) => {
        const { pathname } = new URL(url);
        // Another Waymark at this address keeps its own.
        return pathname.startsWith(this.#page) && !needed.has(pathname);
      });
      await Promise.all(old.map(async (request) => cache.delete(request)));
    });
  }

  /** Get a built file, unless something else answers in its place, such as a proxy's page. */
  async #built(path: string): Promise<Response> {
    const response = await this.#browser.fetch(path);
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || response.redirected || type.startsWith("text/html")) {
      throw new Error(`${path} could not be read`);
    }
    return response;
  }
}
