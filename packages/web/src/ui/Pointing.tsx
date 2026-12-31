/** @file The task the pointer was last on, which becomes the selected one. */

import { useEffect, useState } from "react";

import { AddStops } from "./add-stops.ts";

/**
 * Follows the pointer from task to task, and stays with the last one when it goes elsewhere. Only
 * moving it points at a task: one that a list scrolls under a resting pointer, as the arrow keys
 * do, is not meant.
 */
export class Pointing {
  #task: HTMLElement | null = null;
  /** The row that was pointed at last, also once a key has taken over. */
  #last: HTMLElement | null = null;
  #x = -1;
  #y = -1;
  /** Whether the pointer put the highlight where it is, and not the arrow keys. */
  #isAiming = false;
  readonly #onPoint: (taskId: string) => void;

  /**
   * Point at nothing yet.
   * @param onPoint - Told each time the pointer comes to another task.
   */
  constructor(onPoint: (taskId: string) => void) {
    this.#onPoint = onPoint;
  }

  /** The task the pointer was last on, or null once a key has taken over or it is no longer shown. */
  get taskId(): string | null {
    if (this.#task?.isConnected !== true) {
      return null;
    }
    return this.#task.dataset["taskId"] ?? null;
  }

  /**
   * Whether the task that is highlighted is only one the pointer passed. A key changes it all the
   * same, but a new task does not take its project or day from it.
   */
  get isAiming(): boolean {
    return this.#isAiming;
  }

  /** The group whose row of a task was pointed at last, as a task can be in several; null for none. */
  groupOf(taskId: string): string | null {
    const row = this.#last;
    return row?.isConnected === true && row.dataset["taskId"] === taskId
      ? (row.dataset["in"] ?? null)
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

  /** The highlighted task is meant after all, as when it was opened. */
  settle(): void {
    this.#aim(false);
  }

  /** Forget the row pointed at last too, because the keys have gone on from it. */
  forget(): void {
    this.clear();
    this.#last = null;
    this.#aim(false);
  }

  /** Say who put the highlight where it is, also to the styles: the pointer's is fainter. */
  #aim(byPointer: boolean): void {
    this.#isAiming = byPointer;
    document.documentElement.toggleAttribute("data-aiming", byPointer);
  }

  /** Point at the task an element is part of, if it is part of one. */
  #point(element: Element | null): void {
    const task = Pointing.#taskAt(element);
    if (task === null || task === this.#task) {
      return;
    }
    this.#task = task;
    this.#last = task;
    this.#aim(true);
    const { taskId } = this;
    if (taskId !== null) {
      this.#onPoint(taskId);
    }
  }

  /** The row or block of the task an element is part of. The details of the open task are not one. */
  static #taskAt(element: Element | null): HTMLElement | null {
    return element?.closest<HTMLElement>("[data-task-id]") ?? null;
  }
}

/**
 * The pointer, followed while the screen is there.
 * @param onPoint - Told each time the pointer comes to another task, or null once the focus comes to
 * a line that adds tasks; always the same function.
 */
export function usePointing(
  onPoint: (taskId: string | null) => void,
): Pointing {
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
    // Where a task is added, a key is for the line and not for the task highlighted before.
    const onFocus = ({ target }: FocusEvent): void => {
      if (
        target instanceof Element &&
        target.closest(AddStops.selector) !== null
      ) {
        pointing.clear();
        onPoint(null);
      }
    };
    window.addEventListener("focusin", onFocus);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("focusin", onFocus);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("keydown", onKeyDown);
      pointing.clear();
    };
  }, [pointing, onPoint]);
  return pointing;
}
