/** @file The card that leads back to a new task that was left unfinished, which comes later as it is seldom seen. */

import type { ReactElement } from "react";

import { useController } from "./Controller.tsx";
import { Drafts, type LeftBehind } from "./drafts.ts";
import { NewTaskKeys } from "./new-task-keys.ts";
import { RowTyping } from "./row-work.ts";
import { SectionDrags } from "./section-drags.ts";

/** How long the place where a task was typed has to come up. */
const WAITS_MS = 600;

/** What the card opens. */
export interface UnfinishedWork {
  /** Open the panel for new tasks, which goes on with what was left in it. */
  readonly onQuickAdd: () => void;
  /** Open the panel for spoken tasks, which goes on with those that were left in it. */
  readonly onSpeak: () => void;
}

/** What was left, with a way back to it and one to be rid of it. */
export function UnfinishedCard(
  props: UnfinishedWork & { readonly left: LeftBehind },
): ReactElement {
  const controller = useController();
  const { drafts } = controller;
  const { key, line } = props.left;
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
