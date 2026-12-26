/** @file Tasks that change places slide there, and those that are new appear, so it is clear what moved (G7). */

import { Component, createRef, type ReactElement, type ReactNode } from "react";

import { isStill } from "./leaving.ts";
import type { SectionDrops } from "./section-heading.tsx";

/** The most rows that are followed; more are only put in place, to keep long lists quick. */
const MOST = 300;

const SLIDE: KeyframeAnimationOptions = {
  id: "shuffle",
  duration: 180,
  easing: "cubic-bezier(0.2, 0, 0, 1)",
};

/** Shuffle settings. */
interface ShuffleProps {
  readonly className: string;
  /** What is shown and in which order; a change of it is what is animated. */
  readonly order: string;
  /** What lets sections be dropped in it. */
  readonly drops: SectionDrops;
  readonly children: ReactNode;
}

/** Where each row and heading is, by the group and the task it is of. */
type Places = ReadonlyMap<string, DOMRect>;

/** The rows and headings in a list, or none when there are too many to follow. */
function movable(root: HTMLElement | null): Map<string, HTMLElement> {
  const found = root?.querySelectorAll<HTMLElement>(
    "[data-task-id], .group-heading",
  );
  const all = found === undefined || found.length > MOST ? [] : [...found];
  return new Map(
    all.map((element) => {
      const leg =
        element.closest<HTMLElement>("[data-leg]")?.dataset["leg"] ?? "";
      return [`${element.dataset["taskId"] ?? ""} ${leg}`, element];
    }),
  );
}

/** Where the same task was: in the same group, or in the only other one it has left. */
function placeBefore(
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

/** Whether any of a place is on the screen. */
function isSeen(box: DOMRect): boolean {
  return box.bottom > 0 && box.top < window.innerHeight;
}

/** Slide a row from where it was, or let a new one appear. */
function animate(element: HTMLElement, before: DOMRect | undefined): void {
  const now = element.getBoundingClientRect();
  if (before === undefined) {
    if (isSeen(now)) {
      element.animate([{ opacity: 0 }, { opacity: 1 }], SLIDE);
    }
    return;
  }
  const x = before.left - now.left;
  const y = before.top - now.top;
  if (Math.hypot(x, y) >= 1 && (isSeen(before) || isSeen(now))) {
    element.animate(
      [
        { transform: `translate(${String(x)}px, ${String(y)}px)` },
        { transform: "none" },
      ],
      SLIDE,
    );
  }
}

/** A list whose rows slide to their new places. A class, as only one can look just before a change. */
export class Shuffle extends Component<ShuffleProps> {
  readonly #root = createRef<HTMLDivElement>();

  /** Note where everything is, just before the change is drawn. */
  override getSnapshotBeforeUpdate(previous: ShuffleProps): Places | null {
    if (previous.order === this.props.order || isStill()) {
      return null;
    }
    return new Map(
      [...movable(this.#root.current)].map(([key, element]) => [
        key,
        element.getBoundingClientRect(),
      ]),
    );
  }

  /** Slide what moved from where it was. */
  override componentDidUpdate(
    _props: ShuffleProps,
    _state: unknown,
    before: Places | null,
  ): void {
    if (before === null || before.size === 0) {
      return;
    }
    const now = movable(this.#root.current);
    // What is still sliding is measured where it is going.
    for (const element of now.values()) {
      for (const running of element.getAnimations()) {
        if (running.id === SLIDE.id) {
          running.cancel();
        }
      }
    }
    const moves = [...now].map(
      ([key, element]) => [element, placeBefore(key, before, now)] as const,
    );
    for (const [element, place] of moves) {
      animate(element, place);
    }
  }

  /** The element around the list. */
  override render(): ReactElement {
    return (
      <div
        className={this.props.className}
        ref={this.#root}
        {...this.props.drops}
      >
        {this.props.children}
      </div>
    );
  }
}
