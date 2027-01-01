/** @file The row that was pressed last, which the keys go on from: pressing takes the highlight, and passing over does not. */

import { useEffect, useState } from "react";

import { AddStops } from "./add-stops.ts";

/** Remembers which row of a task was pressed, as a task can be in several groups. */
export class PressedRow {
  #row: HTMLElement | null = null;

  /** The group whose row of a task was pressed last; null for none. */
  groupOf(taskId: string): string | null {
    const row = this.#row;
    return row?.isConnected === true && row.dataset["taskId"] === taskId
      ? (row.dataset["in"] ?? null)
      : null;
  }

  /**
   * Note the row that something pressed is in.
   * @returns The id of its task, or null where no row was pressed.
   */
  press(target: EventTarget | null): string | null {
    const row =
      target instanceof Element
        ? target.closest<HTMLElement>("[data-task-id]")
        : null;
    if (row !== null) {
      this.#row = row;
    }
    return row?.dataset["taskId"] ?? null;
  }

  /** Forget it, because the keys have gone on to another. */
  forget(): void {
    this.#row = null;
  }
}

/**
 * The row pressed last, followed while the screen is there.
 * @param onSelect - Told the task whose row the mouse pressed, or null once the focus comes to a line
 * that adds tasks; always the same function.
 */
export function usePressedRow(
  onSelect: (taskId: string | null) => void,
): PressedRow {
  const [pressed] = useState(() => new PressedRow());
  useEffect(() => {
    const onPress = (event: PointerEvent): void => {
      const taskId = pressed.press(event.target);
      // A finger may be about to swipe or to scroll; its tap is told by the row.
      if (taskId !== null && event.pointerType === "mouse") {
        onSelect(taskId);
      }
    };
    // Where a task is added, a key is for the line and not for the task highlighted before.
    const onFocus = ({ target }: FocusEvent): void => {
      if (
        target instanceof Element &&
        target.closest(AddStops.selector) !== null
      ) {
        onSelect(null);
      }
    };
    window.addEventListener("focusin", onFocus);
    window.addEventListener("pointerdown", onPress);
    return () => {
      window.removeEventListener("focusin", onFocus);
      window.removeEventListener("pointerdown", onPress);
    };
  }, [pressed, onSelect]);
  return pressed;
}
