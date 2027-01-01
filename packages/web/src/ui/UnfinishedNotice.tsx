/** @file Says that a new task was left unfinished somewhere else, and leads back to it. */

import { useSyncExternalStore, type ReactElement } from "react";

import { useController } from "./Controller.tsx";
import { Drafts } from "./drafts.ts";
import { NewTaskKeys } from "./new-task-keys.ts";
import { RowTyping } from "./row-work.ts";
import { SectionDrags } from "./section-drags.ts";

/** How long the place where a task was typed has to come up. */
const WAITS_MS = 600;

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
export function UnfinishedNotice(props: {
  /** Whether something is open over the page. */
  readonly covered: boolean;
  /** How many tasks are selected: the bar for them takes its place. */
  readonly marked: number;
  /** Open the panel for new tasks, which goes on with what was left in it. */
  readonly onQuickAdd: () => void;
  /** Open the panel for spoken tasks, which goes on with those that were left in it. */
  readonly onSpeak: () => void;
}): ReactElement | null {
  const controller = useController();
  const { drafts } = controller;
  const left = useSyncExternalStore(drafts.subscribe, drafts.leftBehind);
  const isTyping = useSyncExternalStore(Typing.follow, Typing.isOn);
  if (left === null || props.covered || props.marked > 0 || isTyping) {
    return null;
  }
  const { key, line } = left;
  const place = NewTaskKeys.placeOf(key);
  // A line below a task opens where that one is listed.
  const near =
    place?.kind === "below"
      ? controller.context().state.task.get(place.taskId)
      : undefined;
  const opensBelow = (): boolean =>
    near !== undefined && RowTyping.addBelow(controller, near);
  /** Go to where it was typed, and say whether its line is open there already. */
  const goThere = (): boolean => {
    switch (place?.kind) {
      case "quickAdd":
        props.onQuickAdd();
        return true;
      case "view":
        controller.navigate(place.ref);
        return false;
      case "subTask":
        controller.openTask(place.taskId);
        return false;
      case "below":
      case "spoken":
      case undefined:
        if (opensBelow()) {
          return true;
        }
        if (near !== undefined) {
          const { state } = controller.context();
          controller.navigate(SectionDrags.projectRef(state, near.projectId));
        }
        return false;
    }
  };
  const goOn = (): void => {
    drafts.askFor(key);
    if (place?.kind === "spoken") {
      props.onSpeak();
      return;
    }
    if (goThere()) {
      drafts.takeAsked(() => true);
      return;
    }
    // Its section, its task, or its calendar can be gone: then it goes on in the panel.
    setTimeout(() => {
      if (
        drafts.takeAsked((asked) => asked === key) !== null &&
        !opensBelow() &&
        drafts.move(key, NewTaskKeys.quickAdd)
      ) {
        props.onQuickAdd();
      }
    }, WAITS_MS);
  };
  return (
    <section className="left-behind" aria-label="Unfinished Task">
      <p role="status">
        <span>
          {NewTaskKeys.isSpoken(key) ? "Spoken tasks" : "Unfinished task"}
        </span>
        <strong>{Drafts.nameOf(line)}</strong>
      </p>
      <button type="button" className="small" onClick={goOn}>
        Continue
      </button>
      <button
        type="button"
        className="quiet small"
        onClick={() => {
          drafts.keep(key, Drafts.nothing);
        }}
      >
        Discard
      </button>
    </section>
  );
}
