/** @file Quick add: a small panel that takes a task from anywhere, without leaving the page (P1). */

import { useCallback, useMemo, type ReactElement } from "react";

import { inboxOf, type WorkspaceState } from "@waymark/sync";

import {
  addTask,
  lineContextFor,
  NO_DEFAULTS,
  takesTasks,
  type AddDefaults,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.js";
import { CaptureLine } from "./capture-line.js";
import { useController } from "./controller.js";
import type { UnfinishedLine } from "./drafts.js";
import { useFocusOnMount } from "./focus.js";
import { Icon } from "./icons.js";
import { Overlay } from "./overlays.js";
import { SyntaxLegend } from "./syntax.js";

const DRAFT = "quick-add";

/** Where a line that says nothing of its own puts a task. */
function placeText(state: WorkspaceState, defaults: AddDefaults): string {
  const project =
    defaults.projectId === null
      ? inboxOf(state)
      : state.project.get(defaults.projectId);
  return [
    project?.name ?? "Inbox",
    ...(defaults.due === "today" ? ["due today"] : []),
    ...defaults.labels.map((label) => `@${label}`),
  ].join(", ");
}

/** The panel. A view that takes tasks gives its project, day, and labels; others give the Inbox. */
export function QuickAdd(props: {
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly onClose: () => void;
}): ReactElement {
  const controller = useController();
  const { drafts } = controller;
  const { view, viewRef, state, now, onClose } = props;
  const input = useFocusOnMount<HTMLInputElement>();
  const defaults = takesTasks(state, viewRef, view)
    ? view.defaults
    : NO_DEFAULTS;
  const { projectId } = defaults;
  const context = useMemo(
    () => lineContextFor(state, now, [], projectId),
    [state, now, projectId],
  );
  const onKeep = useCallback(
    (line: UnfinishedLine) => {
      drafts.keep(DRAFT, line);
    },
    [drafts],
  );
  return (
    <Overlay onClose={onClose}>
      <div className="quick-add" role="dialog" aria-label="New Task">
        <CaptureLine
          context={context}
          projectId={projectId}
          label="New Task"
          placeholder="What needs doing?"
          inputRef={input}
          unfinished={drafts.of(DRAFT)}
          onKeep={onKeep}
          onCancel={onClose}
          onSubmit={(draft, _text, more) => {
            const done = controller.run(
              addTask(controller.context(), draft, defaults),
              "Added task",
            );
            if (done && !more) {
              // The line goes away before it is emptied, so there is nothing to go on with.
              drafts.keep(DRAFT, { text: "", disabled: [] });
              onClose();
            }
            return done;
          }}
        />
        <p className="hint">
          Goes to {placeText(state, defaults)}, unless you type another place.{" "}
          <kbd>Ctrl Enter</kbd> adds it and stays.
        </p>
        <SyntaxLegend shared={state.member.size > 0} onFollow={onClose} />
        <button
          type="button"
          className="icon-button quick-close"
          aria-label="Close"
          title="Close"
          onClick={onClose}
        >
          <Icon name="close" />
        </button>
      </div>
    </Overlay>
  );
}
