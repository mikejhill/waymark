/** @file Page Up, Page Down, Home, and End for the list, wherever the focus was left. */

/** Scrolls the page with the keys for it. */
export class PageKeys {
  /** How far each key scrolls, in screens. */
  static readonly #screens: ReadonlyMap<string, number> = new Map([
    ["PageDown", 0.9],
    ["PageUp", -0.9],
    ["Home", Number.NEGATIVE_INFINITY],
    ["End", Number.POSITIVE_INFINITY],
  ]);
  /** What has its own use for the keys: what scrolls by itself, and what is typed in. */
  static readonly #ownScroll =
    ".view, .panel, .menu-card, .overlay, input, textarea, select, [contenteditable]";

  /**
   * Scroll the page itself when a page key has nothing else to scroll, as after going to a list
   * from Search: the browser would only scroll what has the focus.
   */
  static scroll(event: KeyboardEvent): void {
    const screens = PageKeys.#screens.get(event.key);
    const { target } = event;
    if (
      screens === undefined ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey ||
      (target instanceof Element &&
        target.closest(PageKeys.#ownScroll) !== null)
    ) {
      return;
    }
    const page = document.querySelector("main.view");
    if (page === null) {
      return;
    }
    event.preventDefault();
    const to = page.scrollTop + screens * page.clientHeight;
    page.scrollTop = Math.min(Math.max(to, 0), page.scrollHeight);
  }
}
