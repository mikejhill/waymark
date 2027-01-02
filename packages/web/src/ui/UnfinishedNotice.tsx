/** @file Says that a new task was left unfinished somewhere else, and leads back to it. */

import { useSyncExternalStore, type ReactElement } from "react";

import { useController } from "./Controller.tsx";
import { UnfinishedCard } from "./LaterParts.tsx";
import type { UnfinishedWork } from "./UnfinishedCard.tsx";

/** Whether something is being typed on the page. */
class Typing {
  static readonly #fields =
    "textarea, input:not([type=checkbox], [type=radio])";

  /** Whether the focus is in a field of text. */
  static readonly isOn = (): boolean =>
    document.activeElement?.matches(Typing.#fields) === true;

  /** Be told when the focus comes or goes; returns how to stop. */
  static readonly follow = (listener: () => void): (() => void) => {
    document.addEventListener("focusin", listener);
    document.addEventListener("focusout", listener);
    return () => {
      document.removeEventListener("focusin", listener);
      document.removeEventListener("focusout", listener);
    };
  };
}

/** The notice, while there is such a task, its line is not on the screen, and nothing else is being typed. */
export function UnfinishedNotice(
  props: UnfinishedWork & {
    /** Whether something is open over the page. */
    readonly covered: boolean;
    /** How many tasks are selected: the bar for them takes its place. */
    readonly marked: number;
  },
): ReactElement | null {
  const { covered, marked, ...work } = props;
  const { drafts } = useController();
  const left = useSyncExternalStore(drafts.subscribe, drafts.leftBehind);
  const isTyping = useSyncExternalStore(Typing.follow, Typing.isOn);
  if (left === null || covered || marked > 0 || isTyping) {
    return null;
  }
  return <UnfinishedCard left={left} {...work} />;
}
