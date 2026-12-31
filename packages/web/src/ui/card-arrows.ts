/** @file Moving through a menu with the arrow keys. */

/** Moves the focus through the items of a card with the arrows. */
export class CardArrows {
  /** Controls whose own arrows change their value, move a caret, or walk over days. */
  static readonly #ownArrows =
    "select, textarea, input:not([type=checkbox], [type=radio], [type=file]), button.day";

  /** Go to the next item of a menu's card with the down arrow and to the one before with the up arrow. */
  static move(
    event: Pick<
      KeyboardEvent,
      "key" | "target" | "defaultPrevented" | "preventDefault"
    >,
    card: Element | null | undefined,
  ): void {
    const by =
      event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : null;
    if (
      by === null ||
      card === null ||
      card === undefined ||
      event.defaultPrevented ||
      (event.target instanceof Element &&
        event.target.matches(CardArrows.#ownArrows))
    ) {
      return;
    }
    event.preventDefault();
    CardArrows.#step(card, by);
  }

  /** Put the focus on the next or previous item of a card, around the ends. */
  static #step(card: Element, by: 1 | -1): void {
    const items = [
      ...card.querySelectorAll<HTMLElement>(
        "button:not(:disabled, .day[tabindex='-1']), a, select, input",
      ),
    ];
    const at = items.findIndex((item) => item === document.activeElement);
    const next = at === -1 ? (by === 1 ? 0 : -1) : (at + by) % items.length;
    items.at(next)?.focus();
  }
}
