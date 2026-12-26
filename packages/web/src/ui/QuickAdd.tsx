/** @file Quick add: a small panel that takes a task from anywhere, without leaving the page (P1). */

import { TaskLineParser } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useMemo, useState, type ReactElement } from "react";

import {
  LinePicks,
  NewTasks,
  ReadingContexts,
  ViewContents,
  Views,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.ts";
import { CaptureLine, LineReaders } from "./CaptureLine.tsx";
import { useController } from "./Controller.tsx";
import { useFocusOnMount } from "./Focus.tsx";
import { Icon } from "./Icons.tsx";
import { Overlay } from "./Overlays.tsx";
import { useUnfinished } from "./Unfinished.tsx";

const DRAFT = "quick-add";

/** Whether the panel stays open after adding, as this device was told. */
class KeepOpen {
  /** Where this device remembers whether the panel stays open after adding. */
  static readonly #key = "waymark.quickAdd.keepOpen";

  /** Whether the panel stays open after adding, as last chosen on this device. */
  static isChosen(): boolean {
    try {
      return window.localStorage.getItem(KeepOpen.#key) === "true";
    } catch {
      return false;
    }
  }

  /** Remember the choice on this device; where storage is refused, it lasts as long as the page. */
  static choose(keep: boolean): void {
    try {
      window.localStorage.setItem(KeepOpen.#key, String(keep));
    } catch {
      return;
    }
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
  const [keepOpen, setKeepOpen] = useState(() => KeepOpen.isChosen());
  const defaults = new ViewContents(state).canAdd(viewRef, view)
    ? view.defaults
    : Views.noDefaults;
  const context = useMemo(
    () => new ReadingContexts(state).forLine(now, [], null),
    [state, now],
  );
  // The line says where the task goes and when, so taking the words out takes that away.
  const [begin] = useState(() => {
    const all = controller.context();
    const read = LineReaders.of(all, context, Views.noDefaults);
    const given = new NewTasks(all).soFar(
      TaskLineParser.parse("", context),
      defaults,
      {},
    );
    return new LinePicks(read, { ...all, context }).begin(given);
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
            defaults: Views.noDefaults,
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
                KeepOpen.choose(!keepOpen);
              }}
            >
              <Icon name="pin" />
            </button>
          }
          {...useUnfinished(DRAFT)}
          onCancel={onClose}
          onSubmit={(draft, { more, ...extra }) => {
            const done = controller.run(
              new NewTasks(controller.context()).add(
                draft,
                Views.noDefaults,
                extra,
              ),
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
