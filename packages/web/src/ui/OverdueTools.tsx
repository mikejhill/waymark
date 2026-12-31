/** @file Catching up from the heading of what is late: another day for all of it, or one after the other (P6). */

import { Dates } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useMemo, useState, type ReactElement } from "react";

import {
  FoldActions,
  OverdueActions,
  OverdueLists,
  ReadingContexts,
  Routes,
  type ResolvedView,
  type TaskGroup,
  type ViewRef,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { DatePicker } from "./DatePicker.tsx";
import { OverdueReview } from "./LaterParts.tsx";
import { Menu } from "./Menu.tsx";
import { useApply, useLate, type OverdueToolsProps } from "./OverdueWork.tsx";

/** The buttons in the heading of what is late. */
function OverdueTools(
  props: OverdueToolsProps & {
    readonly reviewing: boolean;
    readonly onReview: (reviewing: boolean) => void;
  },
): ReactElement | null {
  const { late } = useLate(props);
  const apply = useApply();
  return late.length === 0 ? null : (
    <span className="overdue-tools">
      <Menu
        className="small"
        icon="calendar"
        label="Reschedule All"
        title="Reschedule All"
        tip="Move all of these to another day. Deadlines and today’s focus do not change."
        wide
        free
      >
        {(close) => (
          <DatePicker
            label="Date"
            value={null}
            timed={false}
            repeats={false}
            none={null}
            onPick={(change) => {
              close();
              apply((context) =>
                new OverdueActions(context).reschedule(late, change),
              );
            }}
          />
        )}
      </Menu>
      <button
        type="button"
        className="small"
        aria-expanded={props.reviewing}
        aria-label="Reschedule One by One"
        title="Choose a day for each task, one after the other"
        onClick={() => {
          props.onReview(!props.reviewing);
        }}
      >
        One by One
      </button>
    </span>
  );
}

/** What a view has for catching up. */
export interface Overdue {
  /** The buttons, for the heading of what is late. */
  readonly tools: ReactElement | null;
  /** The review, while it is going on. */
  readonly review: ReactElement | null;
  /** How many tasks are late. */
  readonly count: number;
}

/** Shows the buttons and the review above a view that has no heading for what is late, such as one by project. */
export function OverdueBar(props: { readonly overdue: Overdue }): ReactElement {
  const { tools, review, count } = props.overdue;
  return (
    <>
      {tools === null ? null : (
        <div className="overdue-bar">
          <span className="tone-overdue">{count} overdue</span>
          {tools}
        </div>
      )}
      {review}
    </>
  );
}

/** What a view has for catching up with what is late in it; nothing when nothing is. */
export function useOverdue(
  view: ResolvedView,
  viewRef: ViewRef,
  state: WorkspaceState,
): Overdue {
  const controller = useController();
  const here = Routes.hashOf(viewRef);
  // Another view starts without the review.
  const [openIn, setOpenIn] = useState<string | null>(null);
  const { now } = controller.context();
  const day = Dates.format(new ReadingContexts(state).localDate(now));
  // Kept while the view is the same: a long one is drawn again each time the pointer moves on.
  const tasks = useMemo(
    () => OverdueLists.in(view, state, Dates.parse(day)),
    [view, state, day],
  );
  const late = { tasks, state };
  const holds = ({ nodes }: TaskGroup): boolean =>
    nodes.some(({ task }) => late.tasks.includes(task));
  if (late.tasks.length === 0) {
    if (openIn !== null) {
      setOpenIn(null);
    }
    return { tools: null, review: null, count: 0 };
  }
  // The keys act on the row of the task at hand, so the review goes with the rows.
  const isFolded = view.groups.some(
    ({ key, fold }) => key === "overdue" && fold?.folded === true,
  );
  const reviewing = openIn === here && !isFolded;
  const onReview = (open: boolean): void => {
    setOpenIn(open ? here : null);
    if (open) {
      for (const group of view.groups.filter(holds)) {
        controller.run(
          new FoldActions(controller.context()).foldGroup(group, false),
          null,
        );
      }
    }
  };
  return {
    count: late.tasks.length,
    tools: <OverdueTools {...late} reviewing={reviewing} onReview={onReview} />,
    review: reviewing ? (
      <OverdueReview
        key={here}
        {...late}
        onClose={() => {
          setOpenIn(null);
        }}
      />
    ) : null,
  };
}
