/** @file The tasks Today suggests to focus on, for those who turned that on (P6). */

import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import { FocusActions, FocusLists } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";

/** Offers a few tasks to focus on, until some are chosen or the offer is turned down for the day. */
export function FocusOffer(props: {
  readonly state: WorkspaceState;
  readonly now: Date;
}): ReactElement | null {
  const controller = useController();
  const tasks = new FocusLists(props.state, props.now).suggested();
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
