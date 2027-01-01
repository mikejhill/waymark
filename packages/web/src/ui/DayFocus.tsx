/** @file What helps to choose for the day on Today: how much is planned, and what to focus on where that is wanted (P6). */

import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import {
  Arranger,
  FieldChoices,
  Preferences,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.ts";
import { FocusOffer } from "./LaterPanes.tsx";

/** The page these are for. */
class TodayPage {
  /** Whether a view is Today. */
  static is(ref: ViewRef): boolean {
    return ref.kind === "builtin" && ref.id === "today";
  }
}

/** The offer of tasks to focus on, for those who turned it on. */
export function DayFocus(props: {
  readonly viewRef: ViewRef;
  readonly state: WorkspaceState;
  readonly now: Date;
}): ReactElement | null {
  const { viewRef, state, now } = props;
  return TodayPage.is(viewRef) && new Preferences(state).suggestsFocus() ? (
    <FocusOffer state={state} now={now} />
  ) : null;
}

/** How long the tasks of Today take together, once several of them say how long they take. */
export function PlannedTime(props: {
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
}): ReactElement | null {
  const tasks = Arranger.tasksOf(props.view).filter(
    ({ completedAt }) => completedAt === null,
  );
  const lengths = tasks.flatMap(({ durationMinutes }) => durationMinutes ?? []);
  // One task says by itself how long it takes.
  if (!TodayPage.is(props.viewRef) || lengths.length < 2) {
    return null;
  }
  const total = lengths.reduce((sum, minutes) => sum + minutes, 0);
  const unsaid = tasks.length - lengths.length;
  return (
    <p className="planned-time">
      {/* Never as whole days, as that much is not for one day. */}
      {`Your ${String(lengths.length)} tasks with a duration take ${FieldChoices.workText(total)} together${
        unsaid === 0
          ? ""
          : `; ${String(unsaid)} more ${unsaid === 1 ? "has" : "have"} none`
      }.`}
    </p>
  );
}
