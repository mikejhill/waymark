/** @file Completing tasks as of an earlier day, which is where those that repeat go on from. */

import { Dates, type Task } from "@waymark/core";
import type { ReactElement } from "react";

import { BulkActions } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { DatePicker } from "./LaterPanes.tsx";

/** The menu item that goes on to ask on which earlier day tasks were done; nothing when none can be completed. */
export function DoneEarlierItem(props: {
  readonly tasks: readonly Task[];
  readonly editable: boolean;
  readonly onPress: () => void;
}): ReactElement | null {
  return props.editable && BulkActions.mayComplete(props.tasks) ? (
    <button
      type="button"
      className="menu-item"
      data-item="done-earlier"
      title="Say on which earlier day it was done. What repeats goes on from there. Key: Shift E"
      onClick={props.onPress}
    >
      Completed earlier…
    </button>
  ) : null;
}

/** Asks on which day tasks were done, and completes them as of it. */
export function CompleteOn(props: {
  readonly tasks: readonly Task[];
  readonly close: () => void;
  /** What comes after they are completed. */
  readonly onDone?: () => void;
}): ReactElement {
  const controller = useController();
  const { tasks, close, onDone } = props;
  const [only, another] = tasks;
  return (
    <div className="done-earlier">
      <p className="menu-heading">When Was It Done?</p>
      <DatePicker
        label="Day"
        value={null}
        timed={false}
        repeats={false}
        none={null}
        past={{ due: another === undefined ? (only?.due?.date ?? null) : null }}
        onPick={(change) => {
          if (change.kind !== "day") {
            return;
          }
          const result = new BulkActions(controller.context()).completeOn(
            tasks,
            Dates.parse(change.date),
          );
          close();
          if (!result.ok) {
            controller.notify(result.error);
          } else if (controller.run(result.commands, result.label)) {
            onDone?.();
          }
        }}
      />
    </div>
  );
}
