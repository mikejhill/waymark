/** @file Shutting what is open over the page: with Escape, a press elsewhere, or by tabbing away. */

import { useEffect, type RefObject } from "react";

/**
 * Shut something that is open when the reader turns to anything else.
 * @param root - What holds it; presses and the focus inside it leave it open.
 * @param open - Whether it is open now.
 * @param shut - Always the same function, or the listeners are set again.
 */
export function useDismiss(
  root: RefObject<HTMLElement | null>,
  open: boolean,
  shut: () => void,
): void {
  useEffect(() => {
    if (!open) {
      return;
    }
    const isOutside = (target: EventTarget | null): boolean =>
      target instanceof Node && root.current?.contains(target) === false;
    const onPress = (event: PointerEvent): void => {
      if (isOutside(event.target)) {
        shut();
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.stopPropagation();
        shut();
      }
    };
    // Tabbing out of the card closes it, so no key is meant for a menu out of reach.
    const onFocusOut = (event: FocusEvent): void => {
      if (isOutside(event.relatedTarget)) {
        shut();
      }
    };
    const element = root.current;
    window.addEventListener("pointerdown", onPress);
    element?.addEventListener("keydown", onKeyDown);
    element?.addEventListener("focusout", onFocusOut);
    return () => {
      window.removeEventListener("pointerdown", onPress);
      element?.removeEventListener("keydown", onKeyDown);
      element?.removeEventListener("focusout", onFocusOut);
    };
  }, [root, open, shut]);
}
