/** @file The heading that has the focus. */

/** The heading that has the focus. */
export class Headings {
  /** Where a heading says which group it is for. */
  static readonly #selector = "[data-heading-stop]";

  /** The key of the group whose heading has the focus itself, for keys that change it. */
  static focused(): string | null {
    const focused = document.activeElement;
    return focused instanceof HTMLElement && focused.matches(Headings.#selector)
      ? (focused.dataset["headingStop"] ?? null)
      : null;
  }

  /** The key of the group whose heading the focus is in, for the arrows to go on from. */
  static around(): string | null {
    const heading = document.activeElement?.closest<HTMLElement>(
      Headings.#selector,
    );
    return heading?.dataset["headingStop"] ?? null;
  }

  /** The heading of a group. */
  static find(key: string): HTMLElement | null {
    return document.querySelector(`[data-heading-stop="${CSS.escape(key)}"]`);
  }

  /** Go to a group's heading. */
  static land(key: string): void {
    const heading = Headings.find(key);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "nearest" });
  }

  /** Take the focus from a heading, once a task has the keys. */
  static leave(): void {
    if (
      Headings.focused() !== null &&
      document.activeElement instanceof HTMLElement
    ) {
      document.activeElement.blur();
    }
  }
}
