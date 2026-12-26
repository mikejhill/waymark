/** @file Quick add: a small panel that takes a task from anywhere, without leaving the page (P1). */

import { TaskLineParser } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useMemo, useState, type ReactElement } from "react";

import {
  beginLine,
  ReadingContexts,
  newTask,
  newTaskSoFar,
  NO_DEFAULTS,
  takesTasks,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.ts";
import { CaptureLine, readerOf } from "./capture-line.tsx";
import { useController } from "./controller.ts";
import { useFocusOnMount } from "./focus.ts";
import { Icon } from "./icons.tsx";
import { Overlay } from "./overlays.tsx";
import { useUnfinished } from "./unfinished.ts";

const DRAFT = "quick-add";

/** Where this device remembers whether the panel stays open after adding. */
const KEEP_OPEN = "waymark.quickAdd.keepOpen";

/** Whether the panel stays open after adding, as last chosen on this device. */
function keptOpen(): boolean {
  try {
    return window.localStorage.getItem(KEEP_OPEN) === "true";
  } catch {
    return false;
  }
}

/** Remember the choice on this device; where storage is refused, it lasts as long as the page. */
function keepOpenChosen(keep: boolean): void {
  try {
    window.localStorage.setItem(KEEP_OPEN, String(keep));
  } catch {
    return;
  }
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
  const [keepOpen, setKeepOpen] = useState(keptOpen);
  const defaults = takesTasks(state, viewRef, view)
    ? view.defaults
    : NO_DEFAULTS;
  const context = useMemo(
    () => new ReadingContexts(state).forLine(now, [], null),
    [state, now],
  );
  // The line says where the task goes and when, so taking the words out takes that away.
  const [begin] = useState(() => {
    const all = controller.context();
    const read = readerOf(all, context, NO_DEFAULTS);
    const given = newTaskSoFar(
      all,
      TaskLineParser.parse("", context),
      defaults,
      {},
    );
    return beginLine(read, given, { ...all, context });
  });
  return (
    <Overlay onClose={onClose}>
      <div className="quick-add" role="dialog" aria-label="New Task">
        <CaptureLine
          context={context}
          projectId={null}
          begin={begin}
          label="New Task"
          placeholder="What needs doing?"
          inputRef={input}
          describable="always"
          divisible
          addName="Add Task"
          fields={{
            defaults: NO_DEFAULTS,
            shown: true,
            onFollow: onClose,
          }}
          beside={
            <button
              type="button"
              className="icon-button"
              aria-label="Keep Open"
              aria-pressed={keepOpen}
              title="Keep Open"
              onClick={() => {
                setKeepOpen(!keepOpen);
                keepOpenChosen(!keepOpen);
              }}
            >
              <Icon name="pin" />
            </button>
          }
          {...useUnfinished(DRAFT)}
          onCancel={onClose}
          onSubmit={(draft, { more, ...extra }) => {
            const done = controller.run(
              newTask(controller.context(), draft, NO_DEFAULTS, extra),
              "Added task",
            );
            if (done && !more && !keepOpen) {
              // The line goes away before it is emptied, so there is nothing to go on with.
              drafts.keep(DRAFT, { text: "", disabled: [] });
              onClose();
            } else if (done) {
              // Ready for the next one, also after a button took the focus.
              input.current?.focus();
            }
            return done;
          }}
        />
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
