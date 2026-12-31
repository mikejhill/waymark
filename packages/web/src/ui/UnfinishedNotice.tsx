/** @file Says that a new task was left unfinished somewhere else, and leads back to it. */

import { useSyncExternalStore, type ReactElement } from "react";

import { useController } from "./Controller.tsx";
import { Drafts } from "./drafts.ts";
import { NewTaskKeys } from "./new-task-keys.ts";

/** How long the place where a task was typed has to come up. */
const WAITS_MS = 600;

/** The notice, while there is such a task and its line is not on the screen. */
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
  if (left === null || props.covered || props.marked > 0) {
    return null;
  }
  const { key, line } = left;
  const goOn = (): void => {
    const place = NewTaskKeys.placeOf(key);
    if (place?.kind === "spoken") {
      props.onSpeak();
      return;
    }
    drafts.askFor(key);
    if (place?.kind === "quickAdd") {
      drafts.takeAsked(() => true);
      props.onQuickAdd();
    } else if (place?.kind === "view") {
      controller.navigate(place.ref);
    } else if (place !== null) {
      controller.openTask(place.taskId);
    }
    // Its section, its task, or its calendar can be gone: then it goes on in the panel.
    setTimeout(() => {
      if (
        drafts.takeAsked((asked) => asked === key) !== null &&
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
          {key === NewTaskKeys.spoken ? "Spoken tasks" : "Unfinished task"}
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
