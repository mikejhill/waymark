/** @file What the buttons for late tasks and the review of them have in common. */

import { type PlainDate, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import { useContext } from "react";

import {
  OverdueLists,
  ReadingContexts,
  type ActionContext,
  type BulkResult,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { LeavingContext } from "./Leaving.tsx";

/** What the tools need. */
export interface OverdueToolsProps {
  readonly tasks: readonly Task[];
  readonly state: WorkspaceState;
}

/** The late tasks to go through, without those on their way out. */
export function useLate(props: OverdueToolsProps): {
  readonly late: readonly Task[];
  readonly today: PlainDate;
} {
  const leaving = useContext(LeavingContext);
  const { now } = useController().context();
  const today = new ReadingContexts(props.state).localDate(now);
  const late = OverdueLists.toReview(props.tasks, props.state, today).filter(
    ({ id }) => !leaving.has(id),
  );
  return { late, today };
}

/** Runs a change, or says why it cannot be made. */
export function useApply(): (
  build: (context: ActionContext) => BulkResult,
) => void {
  const controller = useController();
  return (build) => {
    const result = build(controller.context());
    if (result.ok) {
      controller.run(result.commands, result.label);
    } else {
      controller.notify(result.error);
    }
  };
}
