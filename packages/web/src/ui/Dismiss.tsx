/** @file Shutting what is open over the page: with Escape, a press elsewhere, or by tabbing away. */

import { useEffect, type RefObject } from "react";

import { Phone } from "./phone.ts";

/** A press beside a card that lies over the page. */
class PressAway {
  /** How long after a press its click can come. */
  static readonly #waits = 700;

  /** Keep the click of a press that has just begun from what is under it. */
  static takeClick(): void {
    const listeners = new AbortController();
    const early = { capture: true, signal: listeners.signal };
    window.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        listeners.abort();
      },
      early,
    );
    window.addEventListener(
      "pointerdown",
      () => {
        listeners.abort();
      },
      early,
    );
    setTimeout(() => {
      listeners.abort();
    }, PressAway.#waits);
  }
}

/**
 * Shut something that is open when the reader turns to anything else.
 * @param root - What holds it; presses and the focus inside it leave it open.
 * @param open - Whether it is open now.
 * @param shut - Always the same function, or the listeners are set again.
 * @param within - A selector for something around it that counts as part of it.
 */
export function useDismiss(
  root: RefObject<HTMLElement | null>,
  open: boolean,
  shut: () => void,
  within?: string,
): void {
  useEffect(() => {
    if (!open) {
      return;
    }
    const element =
      within === undefined
        ? root.current
        : (root.current?.closest<HTMLElement>(within) ?? null);
    const isOutside = (target: EventTarget | null): boolean =>
      target instanceof Element &&
      element?.contains(target) === false &&
      // A message is over everything, also over the card.
      target.closest(".toast") === null;
    const onPress = (event: PointerEvent): void => {
      if (isOutside(event.target)) {
        // Over a page that is covered, a press closes the card and does nothing else.
        if (Phone.hasSheet(element)) {
          event.stopPropagation();
          PressAway.takeClick();
        }
        shut();
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      // Escape can be for a character that is still being chosen.
      if (event.key === "Escape" && !event.isComposing) {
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
    // Before the page has it, so that no swipe or hold begins under the card.
    window.addEventListener("pointerdown", onPress, true);
    element?.addEventListener("keydown", onKeyDown);
    element?.addEventListener("focusout", onFocusOut);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      element?.removeEventListener("keydown", onKeyDown);
      element?.removeEventListener("focusout", onFocusOut);
    };
  }, [root, open, shut, within]);
}
