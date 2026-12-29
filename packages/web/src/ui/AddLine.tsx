/** @file Adding in place: the line at the end of a list, and the one a project or section opens when asked. */

import type { WorkspaceState } from "@waymark/sync";
import {
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";

import {
  NewTasks,
  ReadingContexts,
  Routes,
  type AddPlace,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.ts";
import { AddStops } from "./add-stops.ts";
import { CaptureLine } from "./CaptureLine.tsx";
import { useController } from "./Controller.tsx";
import { Drafts } from "./drafts.ts";
import { FocusReturns } from "./focus-returns.ts";
import { useFocusOnMount } from "./Focus.tsx";
import { Icon } from "./Icons.tsx";
import { useInUse } from "./InUse.tsx";
import { useUnfinished } from "./Unfinished.tsx";

/** What every add line needs to know about where it is. */
export interface AddLineProps {
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
  readonly now: Date;
  /** Called instead of pasting when the pasted text has several lines. */
  readonly onPasteLines: (text: string, place: AddPlace | null) => void;
}

/** Where lines that are not finished are kept for each list. */
class ListDrafts {
  /** Where what is left in a line is kept: with its own list, as that decides where the task goes, and on which day. */
  static keyOf(viewRef: ViewRef, place: AddPlace | undefined): string {
    const list = `list/${Routes.hashOf(viewRef)}`;
    return place === undefined
      ? list
      : `${list}/${place.sectionId ?? place.projectId}`;
  }
}

/** What the arrow keys stop at for a line that adds tasks; Enter then types in it, and Escape comes back to it. */
export function AddStop(props: {
  /** The key of the group it adds to, or {@link AddStops.own}. */
  readonly stop: string;
  /** What it adds to. */
  readonly title: string;
  readonly children: ReactNode;
}): ReactElement {
  const { stop } = props;
  return (
    <div
      className="add-stop"
      data-add-stop={stop}
      tabIndex={-1}
      role="group"
      aria-label={`Adding to ${props.title}`}
      onKeyDownCapture={(event) => {
        if (event.key === "Escape" && event.target !== event.currentTarget) {
          FocusReturns.soon(() => {
            AddStops.land(stop);
          });
        }
      }}
    >
      {props.children}
    </div>
  );
}

/** A capture line with the fields of the new task under it while it is in use. */
export function AddLine(
  props: AddLineProps & {
    readonly label: string;
    readonly place?: AddPlace;
    readonly inputRef?: Ref<HTMLInputElement>;
    readonly onCancel?: () => void;
  },
): ReactElement {
  const controller = useController();
  const { view, state, now, place, inputRef, onCancel } = props;
  const key = ListDrafts.keyOf(props.viewRef, place);
  const defaults = { ...view.defaults, ...place };
  const { projectId } = defaults;
  const context = useMemo(
    () => new ReadingContexts(state).forLine(now, [], projectId),
    [state, now, projectId],
  );
  const root = useRef<HTMLDivElement>(null);
  const inUse = useInUse(root, () => {
    // A line opened for one task goes again when nothing was typed in it.
    if (Drafts.isEmpty(controller.drafts.of(key))) {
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
          props.onPasteLines(text, place ?? null);
        }}
        onSubmit={(draft, extra) =>
          controller.run(
            new NewTasks(controller.context()).add(draft, defaults, extra),
            "Added task",
            { silent: true },
          )
        }
      />
    </div>
  );
}

/** The end of a project or section: a button that turns into a line. */
export function AddToGroup(
  props: AddLineProps & {
    readonly place: AddPlace;
    /** What the project or section is called. */
    readonly title: string;
  },
): ReactElement {
  const { drafts } = useController();
  const { place, title } = props;
  // A line left unfinished is still open when the reader comes back.
  const [open, setOpen] = useState(
    () => !Drafts.isEmpty(drafts.of(ListDrafts.keyOf(props.viewRef, place))),
  );
  if (!open) {
    return (
      <button
        type="button"
        className="quiet add-button"
        aria-label={`Add Task to ${title}`}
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

/** The line a project or section opened, ready to type in. */
function FocusedLine(
  props: AddLineProps & {
    readonly place: AddPlace;
    readonly title: string;
    readonly onCancel: () => void;
  },
): ReactElement {
  const input = useFocusOnMount<HTMLInputElement>();
  return (
    <AddLine {...props} inputRef={input} label={`New Task in ${props.title}`} />
  );
}
