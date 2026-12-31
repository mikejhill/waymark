/** @file The heading that has the focus. */

import { AddStops } from "./add-stops.ts";

/** The heading that has the focus. */
export class Headings {
  /** Where a heading says which group it is for. */
  static readonly #selector = "[data-heading-stop]";

  /** The key of the group whose heading has the focus itself, for keys that change it. */
  static focused(): string | null {
    const focused = document.activeElement;
    return focused instanceof HTMLElement && focused.matches(Headings.#selector)
      ? (focused.dataset["headingStop"] ?? null)
      : null;
  }

  /** The key of the group whose heading the focus is in, for the arrows to go on from. */
  static around(): string | null {
    const heading = document.activeElement?.closest<HTMLElement>(
      Headings.#selector,
    );
    return heading?.dataset["headingStop"] ?? null;
  }

  /** The heading of a group. */
  static find(key: string): HTMLElement | null {
    return document.querySelector(`[data-heading-stop="${CSS.escape(key)}"]`);
  }

  /** Go to a group's heading. */
  static land(key: string): void {
    const heading = Headings.find(key);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "nearest" });
  }

  /** Go to the heading after a group's, or the one before when it is the last, as its group is about to go. */
  static landBeside(key: string): void {
    const all = [...document.querySelectorAll<HTMLElement>(Headings.#selector)];
    const at = all.findIndex((each) => each.dataset["headingStop"] === key);
    const beside = (all[at + 1] ?? all[at - 1])?.dataset["headingStop"];
    if (beside !== undefined) {
      Headings.land(beside);
    }
  }

  /** Take the focus from whatever part of a list has it, so that nothing is highlighted. */
  static leaveList(): void {
    const focused = document.activeElement;
    if (
      focused instanceof HTMLElement &&
      focused.closest(
        `[data-task-id], ${Headings.#selector}, ${AddStops.selector}`,
      ) !== null
    ) {
      focused.blur();
    }
  }

  /** Take the focus from a heading or a highlighted add line, once a task has the keys; not from what is typed in. */
  static leave(): void {
    const focused = document.activeElement;
    if (
      focused instanceof HTMLElement &&
      focused.matches(`${Headings.#selector}, ${AddStops.selector}`)
    ) {
      focused.blur();
    }
  }
}
