/** @file What helps to choose for the day on Today: what to focus on, and how much is planned (P6). */

import type { Layout } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import {
  Arranger,
  FieldChoices,
  FocusActions,
  FocusLists,
  type ResolvedView,
  type ViewRef,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";

/** The page these are for. */
class TodayPage {
  /** Whether a view is Today. */
  static is(ref: ViewRef): boolean {
    return ref.kind === "builtin" && ref.id === "today";
  }
}

/** Offers a few tasks to focus on, until some are chosen or the offer is turned down for the day. */
export function FocusOffer(props: {
  readonly viewRef: ViewRef;
  readonly layout: Layout;
  readonly state: WorkspaceState;
  readonly now: Date;
}): ReactElement | null {
  const controller = useController();
  // A calendar has no place at its top for the focus.
  const hasTop = ["list", "board", "table"].includes(props.layout);
  const tasks =
    hasTop && TodayPage.is(props.viewRef)
      ? new FocusLists(props.state, props.now).suggested()
      : [];
  if (tasks.length === 0) {
    return null;
  }
  return (
    <section className="focus-offer" aria-label="Suggested Focus">
      <p>
        <span className="review-facts">Focus on</span>{" "}
        {tasks.map(({ id, title }, index) => (
          <span key={id}>
            {index === 0 ? "" : " · "}
            <button
              type="button"
              className="review-title"
              title="Open its details"
              onClick={() => {
                controller.openTask(id);
              }}
            >
              {title}
            </button>
          </span>
        ))}
      </p>
      <span className="focus-answers">
        <button
          type="button"
          className="small"
          title="Put these at the top of Today, until the day is over"
          onClick={() => {
            controller.run(
              new FocusActions(controller.context()).set(tasks, true),
              "Set today’s focus",
            );
          }}
        >
          Use as Focus
        </button>
        <button
          type="button"
          className="quiet small"
          title="Suggest nothing more today"
          onClick={() => {
            controller.run(
              new FocusActions(controller.context()).set([], true),
              "Hid the suggestion for today",
            );
          }}
        >
          Not Today
        </button>
      </span>
    </section>
  );
}

/** How long the tasks of Today take together, as far as they say. */
export function PlannedTime(props: {
  readonly view: ResolvedView;
  readonly viewRef: ViewRef;
}): ReactElement | null {
  const tasks = Arranger.tasksOf(props.view).filter(
    ({ completedAt }) => completedAt === null,
  );
  const minutes = tasks.reduce(
    (sum, { durationMinutes }) => sum + (durationMinutes ?? 0),
    0,
  );
  const unsaid = tasks.filter(
    ({ durationMinutes }) => durationMinutes === null,
  ).length;
  return minutes === 0 || !TodayPage.is(props.viewRef) ? null : (
    <span
      className="planned-time"
      title={
        unsaid === 0
          ? "The durations of these tasks together"
          : `The durations of these tasks together; ${String(unsaid)} without one`
      }
    >
      {/* Never as whole days, as that much is not for one day. */}
      {FieldChoices.workText(minutes)} planned
    </span>
  );
}
