/** @file Where Waymark is on its host: at the root, or under the path Home Assistant gives it. */

/** Knows the address of the page. */
export class AppAddress {
  /** What Home Assistant's own pages show an app under. */
  static readonly #homeAssistant = /^\/api\/hassio_ingress\/[\w-]+(?=\/|$)/;

  /** The path before everything of Waymark's, without a slash at the end; empty at the root. */
  static get base(): string {
    // Without a page, as in tests of what a page shows, there is no path either.
    return typeof window === "undefined"
      ? ""
      : (AppAddress.#homeAssistant.exec(window.location.pathname)?.[0] ?? "");
  }

  /**
   * Whether this page is inside Home Assistant, which signs people in, shares its address with
   * Waymark, and has a service worker of its own that is to be left alone.
   */
  static get inHomeAssistant(): boolean {
    return AppAddress.base !== "";
  }

  /** The address of something of Waymark's, from its path, which begins with a slash. */
  static of(path: string): string {
    return `${AppAddress.base}${path}`;
  }
}
