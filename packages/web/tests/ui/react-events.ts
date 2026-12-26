/** @file Events as React hands them on, for classes that are given one. */

import type { DragEvent as Dragged, KeyboardEvent as Pressed } from "react";

/** Makes events of React's kind around the browser's. */
export class ReactEvents {
  /** Press a key on an element, handled by what is around it. */
  static press<E extends HTMLElement>(
    target: HTMLElement,
    around: E,
    init: KeyboardEventInit,
  ): Pressed<E> {
    const native = new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    const event = {
      key: native.key,
      ctrlKey: native.ctrlKey,
      metaKey: native.metaKey,
      altKey: native.altKey,
      shiftKey: native.shiftKey,
      target,
      currentTarget: around,
      nativeEvent: native,
      getModifierState: (key: string) => native.getModifierState(key),
      preventDefault: () => {
        native.preventDefault();
      },
      stopPropagation: () => {
        native.stopPropagation();
      },
    };
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- this is all of it that the classes read
    return event as unknown as Pressed<E>;
  }

  /** Drag something over an element. */
  static drag(
    target: EventTarget,
    {
      x = 0,
      y = 0,
      types = [],
    }: {
      readonly x?: number;
      readonly y?: number;
      readonly types?: readonly string[];
    },
  ): Dragged {
    const event = { target, clientX: x, clientY: y, dataTransfer: { types } };
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- this is all of it that the classes read
    return event as unknown as Dragged;
  }

  /** Give an element a place on the page, as nothing is laid out in jsdom. */
  static place(element: Element, top: number, left = 0): void {
    element.getBoundingClientRect = () => new DOMRect(left, top, 100, 20);
  }
}
