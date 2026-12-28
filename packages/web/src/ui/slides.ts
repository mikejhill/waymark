/** @file Rows sliding to where they go. */

import { Motion } from "./motion.ts";

/** Where each row and heading is, by the group and the task it is of. */
export type Places = ReadonlyMap<string, DOMRect>;

/** Slides rows to where they go. */
export class Slides {
  /** The most rows that are followed; more are only put in place, to keep long lists quick. */
  static readonly #most = 300;
  /** What the slides are called, to tell them from other animations. */
  static readonly id = "shuffle";

  /** The rows and headings in a list, or none when there are too many to follow. */
  static movable(root: HTMLElement | null): Map<string, HTMLElement> {
    const found = root?.querySelectorAll<HTMLElement>(
      "[data-task-id], .group-heading",
    );
    const all =
      found === undefined || found.length > Slides.#most ? [] : [...found];
    return new Map(
      all.map((element) => {
        const leg =
          element.closest<HTMLElement>("[data-leg]")?.dataset["leg"] ?? "";
        return [`${element.dataset["taskId"] ?? ""} ${leg}`, element];
      }),
    );
  }

  /** Where the same task was: in the same group, or in the only other one it has left. */
  static placeBefore(
    key: string,
    before: Places,
    now: ReadonlyMap<string, HTMLElement>,
  ): DOMRect | undefined {
    const same = before.get(key);
    const id = key.slice(0, key.indexOf(" ") + 1);
    if (same !== undefined || id === " ") {
      return same;
    }
    const left = [...before].filter(
      ([other]) => other.startsWith(id) && !now.has(other),
    );
    return left.length === 1 ? left[0]?.[1] : undefined;
  }

  /** Slide a row from where it was, or let a new one appear. */
  static animate(element: HTMLElement, before: DOMRect | undefined): void {
    const now = element.getBoundingClientRect();
    if (before === undefined) {
      if (Slides.#isSeen(now)) {
        element.animate([{ opacity: 0 }, { opacity: 1 }], Slides.#slide());
      }
      return;
    }
    const x = before.left - now.left;
    const y = before.top - now.top;
    if (
      Math.hypot(x, y) >= 1 &&
      (Slides.#isSeen(before) || Slides.#isSeen(now))
    ) {
      element.animate(
        [
          { transform: `translate(${String(x)}px, ${String(y)}px)` },
          { transform: "none" },
        ],
        Slides.#slide(),
      );
    }
  }

  /** How a row moves, at the speed the account chose. */
  static #slide(): KeyframeAnimationOptions {
    return {
      id: Slides.id,
      duration: Motion.time(180),
      easing: "cubic-bezier(0.2, 0, 0, 1)",
    };
  }

  /** Whether any of a place is on the screen. */
  static #isSeen(box: DOMRect): boolean {
    return box.bottom > 0 && box.top < window.innerHeight;
  }
}
