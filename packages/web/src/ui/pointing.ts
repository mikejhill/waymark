/** @file The task under the pointer, which the keyboard acts on before the selected one. */

import { useEffect, useState } from "react";

/** The row or block of the task an element is part of. */
function taskAt(element: Element | null): HTMLElement | null {
  return element?.closest<HTMLElement>("[data-task-id]") ?? null;
}

/**
 * Follows the pointer without drawing the screen again. Only moving it points at a task: one
 * that a list scrolls under a resting pointer, as the arrow keys do, is not meant.
 */
export class Pointing {
  #task: HTMLElement | null = null;
  #x = -1;
  #y = -1;

  /** The task under the pointer, or null once a key has taken over or it is no longer shown. */
  get taskId(): string | null {
    return this.#task?.isConnected === true
      ? (this.#task.dataset["taskId"] ?? null)
      : null;
  }

  /** Point at what is under a moved mouse. */
  follow(event: PointerEvent): void {
    const { clientX, clientY } = event;
    const moved = clientX !== this.#x || clientY !== this.#y;
    if (event.pointerType !== "mouse" || !moved) {
      return;
    }
    this.#x = clientX;
    this.#y = clientY;
    this.#task = event.target instanceof Element ? taskAt(event.target) : null;
    document.documentElement.dataset["pointing"] = "";
  }

  /** Follow a list scrolled with the wheel, while the pointer is in charge. */
  scrolled(): void {
    if ("pointing" in document.documentElement.dataset) {
      this.#task = taskAt(document.elementFromPoint(this.#x, this.#y));
    }
  }

  /** Stop pointing, because a key was used or the pointer left. */
  clear(): void {
    this.#task = null;
    delete document.documentElement.dataset["pointing"];
  }
}

/** The pointer, followed while the screen is there. */
export function usePointing(): Pointing {
  const [pointing] = useState(() => new Pointing());
  useEffect(() => {
    const root = document.documentElement;
    const onMove = (event: PointerEvent): void => {
      pointing.follow(event);
    };
    const onScroll = (): void => {
      pointing.scrolled();
    };
    const onLeave = (): void => {
      pointing.clear();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("scroll", onScroll, true);
    root.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll, true);
      root.removeEventListener("pointerleave", onLeave);
      pointing.clear();
    };
  }, [pointing]);
  return pointing;
}
