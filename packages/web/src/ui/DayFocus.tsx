/** @file What helps to choose for the day on Today: what to focus on, and how much is planned (P6). */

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
  readonly state: WorkspaceState;
  readonly now: Date;
}): ReactElement | null {
  const controller = useController();
  const tasks = TodayPage.is(props.viewRef)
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
              title="Open details"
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
          title="Show these at the top of Today until the day ends"
          onClick={() => {
            controller.run(
              new FocusActions(controller.context()).set(tasks, true),
              "Added to today’s focus",
            );
          }}
        >
          Add to Focus
        </button>
        <button
          type="button"
          className="quiet small"
          title="Hide these suggestions until tomorrow"
          onClick={() => {
            controller.run(
              new FocusActions(controller.context()).set([], true),
              "Suggestions are hidden until tomorrow",
            );
          }}
        >
          Not Today
        </button>
      </span>
    </section>
  );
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
