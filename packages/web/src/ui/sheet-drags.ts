/** @file Pulling a card down with a finger, off the bottom of a phone's screen. */

import { Phone } from "./phone.ts";

/** A finger on a card. */
interface Pull {
  readonly sheet: HTMLElement;
  readonly id: number;
  readonly x: number;
  readonly y: number;
  /** Whether it moves the card, and does not scroll what is in it. */
  moves: boolean;
}

/** Lets a finger pull down whatever came up from the bottom of the screen. */
export class SheetDrags {
  /** How far a finger goes before it is known where to. */
  static readonly #starts = 8;
  /** How far down a card is pulled for it to go away. */
  static readonly #ends = 90;

  /**
   * Follow the fingers on the page.
   * @param close - Closes what came up last.
   * @returns How to stop.
   */
  static follow(close: () => void): () => void {
    const listeners = new AbortController();
    const { signal } = listeners;
    let pull: Pull | null = null;
    const letGo = (): void => {
      pull?.sheet.style.removeProperty("translate");
      pull = null;
    };
    const onStart = (event: TouchEvent): void => {
      letGo();
      const touch = event.touches[0];
      const sheet = Phone.sheetOf(event.target);
      if (
        event.touches.length === 1 &&
        touch !== undefined &&
        sheet !== null &&
        SheetDrags.#isAtTop(event.target, sheet)
      ) {
        const { identifier: id, clientX: x, clientY: y } = touch;
        pull = { sheet, id, x, y, moves: false };
      }
    };
    const onMove = (event: TouchEvent): void => {
      const touch = [...event.touches].find(
        ({ identifier }) => identifier === pull?.id,
      );
      if (pull === null || touch === undefined) {
        return;
      }
      const down = touch.clientY - pull.y;
      if (!pull.moves) {
        const across = Math.abs(touch.clientX - pull.x);
        if (Math.max(Math.abs(down), across) < SheetDrags.#starts) {
          return;
        }
        if (down < across) {
          pull = null;
          return;
        }
        pull.moves = true;
      }
      if (event.cancelable) {
        event.preventDefault();
      }
      pull.sheet.style.setProperty(
        "translate",
        `0 ${String(Math.max(0, down))}px`,
      );
    };
    const onEnd = (event: TouchEvent): void => {
      const touch = [...event.changedTouches].find(
        ({ identifier }) => identifier === pull?.id,
      );
      const isAway =
        pull?.moves === true &&
        touch !== undefined &&
        touch.clientY - pull.y >= SheetDrags.#ends;
      letGo();
      if (isAway) {
        close();
      }
    };
    window.addEventListener("touchstart", onStart, { signal, passive: true });
    window.addEventListener("touchmove", onMove, { signal, passive: false });
    window.addEventListener("touchend", onEnd, { signal });
    window.addEventListener("touchcancel", letGo, { signal });
    return () => {
      listeners.abort();
    };
  }

  /** Whether nothing between a touch and its card is scrolled down or takes the finger for itself. */
  static #isAtTop(target: EventTarget | null, sheet: HTMLElement): boolean {
    let at = target instanceof Element ? target : null;
    while (at !== null) {
      if (at.scrollTop > 0 || at.matches("select, [draggable=true], .grip")) {
        return false;
      }
      at = at === sheet ? null : at.parentElement;
    }
    return true;
  }
}
