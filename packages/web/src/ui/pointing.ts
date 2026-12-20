/** @file The task the pointer was last on, which becomes the selected one. */

import { useEffect, useState } from "react";

/** The row or block of the task an element is part of, or the details of the open one. */
function taskAt(element: Element | null): HTMLElement | null {
  return (
    element?.closest<HTMLElement>("[data-task-id], [data-open-task]") ?? null
  );
}

/**
 * Follows the pointer from task to task, and stays with the last one when it goes elsewhere. Only
 * moving it points at a task: one that a list scrolls under a resting pointer, as the arrow keys
 * do, is not meant.
 */
export class Pointing {
  #task: HTMLElement | null = null;
  #x = -1;
  #y = -1;
  readonly #onPoint: (taskId: string) => void;

  /** @param onPoint - Told each time the pointer comes to another task. */
  constructor(onPoint: (taskId: string) => void) {
    this.#onPoint = onPoint;
  }

  /** The task the pointer was last on, or null once a key has taken over or it is no longer shown. */
  get taskId(): string | null {
    if (this.#task?.isConnected !== true) {
      return null;
    }
    const { taskId, openTask } = this.#task.dataset;
    return taskId ?? openTask ?? null;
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
    document.documentElement.dataset["pointing"] = "";
    this.#point(event.target instanceof Element ? event.target : null);
  }

  /** Follow a list scrolled with the wheel, while the pointer is in charge. */
  scrolled(): void {
    if ("pointing" in document.documentElement.dataset) {
      this.#point(document.elementFromPoint(this.#x, this.#y));
    }
  }

  /** Stop pointing, because a key was used or another task was chosen. */
  clear(): void {
    this.#task = null;
    delete document.documentElement.dataset["pointing"];
  }

  /** Point at the task an element is part of, if it is part of one. */
  #point(element: Element | null): void {
    const task = taskAt(element);
    if (task === null || task === this.#task) {
      return;
    }
    this.#task = task;
    const { taskId } = this;
    if (taskId !== null) {
      this.#onPoint(taskId);
    }
  }
}

/**
 * The pointer, followed while the screen is there.
 * @param onPoint - Told each time the pointer comes to another task; always the same function.
 */
export function usePointing(onPoint: (taskId: string) => void): Pointing {
  const [pointing] = useState(() => new Pointing(onPoint));
  useEffect(() => {
    const onMove = (event: PointerEvent): void => {
      pointing.follow(event);
    };
    const onScroll = (): void => {
      pointing.scrolled();
    };
    // Going through the page with Tab, a key is for what has the focus.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Tab") {
        pointing.clear();
      }
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("keydown", onKeyDown);
      pointing.clear();
    };
  }, [pointing]);
  return pointing;
}
