/** @file What is different on a phone: cards come up from the bottom, and go away when they are pulled down. */

/** Knows when the page has the layout of a phone. */
export class Phone {
  /** The same width as in the styles. */
  static readonly #narrow = "(width < 760px)";

  /** What comes up from the bottom of a phone's screen. */
  static readonly #sheet = ".menu-card, .row-field, .quick-add";

  /** Whether the page has the layout of a phone now. */
  static isNarrow(): boolean {
    return window.matchMedia(Phone.#narrow).matches;
  }

  /**
   * Watch for the page getting the other layout, as when the phone is turned.
   * @returns How to stop.
   */
  static onTurn(work: () => void): () => void {
    const query = window.matchMedia(Phone.#narrow);
    query.addEventListener("change", work);
    return () => {
      query.removeEventListener("change", work);
    };
  }

  /** What an element is in that comes up from the bottom, if anything. */
  static sheetOf(target: EventTarget | null): HTMLElement | null {
    return target instanceof Element && Phone.isNarrow()
      ? target.closest<HTMLElement>(Phone.#sheet)
      : null;
  }

  /** Whether an element is a card that comes up from the bottom, or holds one. */
  static hasSheet(element: Element | null): boolean {
    return (
      Phone.isNarrow() &&
      (element?.matches(Phone.#sheet) === true ||
        element?.querySelector(Phone.#sheet) instanceof Element)
    );
  }
}
