/** @file Home and End for the page, wherever the focus was left, and Page Up and Page Down where there are no tasks to go through. */

/** Scrolls the page with the keys for it. */
export class PageKeys {
  /** How much of a screen Page Up and Page Down scroll. */
  static readonly #share = 0.9;
  /** How far each key scrolls, in screens. */
  static readonly #screens: ReadonlyMap<string, number> = new Map([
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
    if (PageKeys.#by(screens)) {
      event.preventDefault();
    }
  }

  /** Scroll a page on or back. */
  static turn(step: 1 | -1): void {
    PageKeys.#by(step * PageKeys.#share);
  }

  /** Scroll by so many screens; returns whether there is a page to scroll. */
  static #by(screens: number): boolean {
    const page = document.querySelector("main.view");
    if (page === null) {
      return false;
    }
    const to = page.scrollTop + screens * page.clientHeight;
    page.scrollTop = Math.min(Math.max(to, 0), page.scrollHeight);
    return true;
  }
}
