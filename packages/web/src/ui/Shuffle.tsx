/** @file Tasks that change places slide there, and those that are new appear, so it is clear what moved (G7). */

import { Component, createRef, type ReactElement, type ReactNode } from "react";

import { Departures } from "./departures.ts";
import type { SectionDrops } from "./SectionHeading.tsx";
import { Slides, type Places } from "./slides.ts";

/** Shuffle settings. */
interface ShuffleProps {
  readonly className: string;
  /** What is shown and in which order; a change of it is what is animated. */
  readonly order: string;
  /** What lets sections be dropped in it. */
  readonly drops: SectionDrops;
  readonly children: ReactNode;
}

/** A list whose rows slide to their new places. A class, as only one can look just before a change. */
export class Shuffle extends Component<ShuffleProps> {
  readonly #root = createRef<HTMLDivElement>();

  /** Note where everything is, just before the change is drawn. */
  override getSnapshotBeforeUpdate(previous: ShuffleProps): Places | null {
    if (previous.order === this.props.order || Departures.isStill()) {
      return null;
    }
    return new Map(
      [...Slides.movable(this.#root.current)].map(([key, element]) => [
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
    const now = Slides.movable(this.#root.current);
    // What is still sliding is measured where it is going.
    for (const element of now.values()) {
      for (const running of element.getAnimations()) {
        if (running.id === Slides.slide.id) {
          running.cancel();
        }
      }
    }
    const moves = [...now].map(
      ([key, element]) =>
        [element, Slides.placeBefore(key, before, now)] as const,
    );
    for (const [element, place] of moves) {
      Slides.animate(element, place);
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
