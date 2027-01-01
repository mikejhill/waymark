/** @file The menu item for a task that was done on an earlier day. */

import type { Task } from "@waymark/core";
import type { ReactElement } from "react";

import { BulkActions } from "../workspace/index.ts";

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
