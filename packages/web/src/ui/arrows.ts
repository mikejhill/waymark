/** @file Moving through a menu with the arrow keys. */

/** Controls whose own arrows change their value or move a caret. */
const OWN_ARROWS =
  "select, textarea, input:not([type=checkbox], [type=radio], [type=file])";

/** Put the focus on the next or previous item of a card, around the ends. */
function step(card: Element, by: 1 | -1): void {
  const items = [
    ...card.querySelectorAll<HTMLElement>("button, a, select, input"),
  ];
  const at = items.findIndex((item) => item === document.activeElement);
  const next = at === -1 ? (by === 1 ? 0 : -1) : (at + by) % items.length;
  items.at(next)?.focus();
}

/** Go to the next item of a menu's card with the down arrow and to the one before with the up arrow. */
export function moveInCard(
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
    (event.target instanceof Element && event.target.matches(OWN_ARROWS))
  ) {
    return;
  }
  event.preventDefault();
  step(card, by);
}
