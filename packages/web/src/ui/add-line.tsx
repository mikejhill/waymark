/** @file Adding in place: the line at the end of a list, and the one a section opens when asked. */

import type { Section } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useMemo, useRef, useState, type ReactElement, type Ref } from "react";

import {
  ReadingContexts,
  hashOf,
  newTask,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.ts";
import { CaptureLine } from "./capture-line.tsx";
import { useController } from "./controller.ts";
import { isEmptyLine } from "./drafts.ts";
import { useFocusOnMount } from "./focus.ts";
import { Icon } from "./icons.tsx";
import { useInUse } from "./in-use.ts";
import { useUnfinished } from "./unfinished.ts";

/** What every add line needs to know about where it is. */
export interface AddPlace {
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
  readonly now: Date;
  /** Called instead of pasting when the pasted text has several lines. */
  readonly onPasteLines: (text: string, sectionId: string | null) => void;
}

/** Where what is left in a line is kept: with its own list, as that decides where the task goes. */
function draftKey(viewRef: ViewRef, section: Section | undefined): string {
  return section === undefined
    ? `list/${hashOf(viewRef)}`
    : `section/${section.id}`;
}

/** A capture line with the fields of the new task under it while it is in use. */
export function AddLine(
  props: AddPlace & {
    readonly label: string;
    readonly section?: Section;
    readonly inputRef?: Ref<HTMLInputElement>;
    readonly onCancel?: () => void;
  },
): ReactElement {
  const controller = useController();
  const { view, state, now, section, inputRef, onCancel } = props;
  const key = draftKey(props.viewRef, section);
  const defaults =
    section === undefined
      ? view.defaults
      : {
          ...view.defaults,
          projectId: section.projectId,
          sectionId: section.id,
        };
  const { projectId } = defaults;
  const context = useMemo(
    () => new ReadingContexts(state).forLine(now, [], projectId),
    [state, now, projectId],
  );
  const root = useRef<HTMLDivElement>(null);
  const inUse = useInUse(root, () => {
    // A line opened for one task goes again when nothing was typed in it.
    if (isEmptyLine(controller.drafts.of(key))) {
      onCancel?.();
    }
  });
  return (
    <div className="add-line" ref={root}>
      <CaptureLine
        key={key}
        context={context}
        projectId={projectId}
        label={props.label}
        placeholder="Add a task"
        describable
        divisible
        fields={{ defaults, shown: inUse }}
        {...(inputRef === undefined ? {} : { inputRef })}
        {...useUnfinished(key)}
        {...(onCancel === undefined ? {} : { onCancel })}
        onPasteLines={(text) => {
          props.onPasteLines(text, section?.id ?? null);
        }}
        onSubmit={(draft, extra) =>
          controller.run(
            newTask(controller.context(), draft, defaults, extra),
            "Added task",
            { silent: true },
          )
        }
      />
    </div>
  );
}

/** The end of a section: a button that turns into a line. */
export function AddToSection(
  props: AddPlace & { readonly section: Section },
): ReactElement {
  const { drafts } = useController();
  const { section } = props;
  // A line left unfinished is still open when the reader comes back.
  const [open, setOpen] = useState(
    () => !isEmptyLine(drafts.of(draftKey(props.viewRef, section))),
  );
  if (!open) {
    return (
      <button
        type="button"
        className="quiet add-button"
        aria-label={`Add Task to ${section.name}`}
        onClick={() => {
          setOpen(true);
        }}
      >
        <Icon name="plus" /> Add a task
      </button>
    );
  }
  return (
    <FocusedLine
      {...props}
      onCancel={() => {
        setOpen(false);
      }}
    />
  );
}

/** The line a section opened, ready to type in. */
function FocusedLine(
  props: AddPlace & {
    readonly section: Section;
    readonly onCancel: () => void;
  },
): ReactElement {
  const input = useFocusOnMount<HTMLInputElement>();
  return (
    <AddLine
      {...props}
      inputRef={input}
      label={`New Task in ${props.section.name}`}
    />
  );
}
