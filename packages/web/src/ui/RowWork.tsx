/** @file What is being typed in a row of a list now, for the rows to know (P1). */

import { createContext, useContext } from "react";

import type { KeyedField, TaskGroup } from "../workspace/index.ts";

/** What is being typed or picked, and in which row: a task can be in several groups. */
export type RowWork = {
  readonly taskId: string;
  /** The key of the group the row is in. */
  readonly group: string;
} &
  /** The caret starts where the title was pressed, or else at its end. */
  (
    | { readonly kind: "title"; readonly caret?: number | undefined }
    | { readonly kind: "subTask" }
    /** A task below it, and then below the one that was added last. */
    | { readonly kind: "below"; readonly after?: string | undefined }
    /** One field of the task, picked beside its row. */
    | { readonly kind: "field"; readonly field: KeyedField }
  );

/** What is being typed in a row now; null for nothing. */
// eslint-disable-next-line no-restricted-syntax -- React shares a context by the constant that holds it
export const RowWorkContext = createContext<RowWork | null>(null);

/** Whether the title of a task is being typed in its row in a group. */
export function useIsTitleTyped(taskId: string, group: string): boolean {
  const work = useContext(RowWorkContext);
  return (
    work?.kind === "title" && work.taskId === taskId && work.group === group
  );
}

/** Where the caret starts in the title that is being typed; undefined for its end. */
export function useTitleCaret(): number | undefined {
  const work = useContext(RowWorkContext);
  return work?.kind === "title" ? work.caret : undefined;
}

/** Where a line for new tasks is in a list. */
export interface LineSpot {
  /** The task it was opened for. */
  readonly taskId: string;
  /** The row it comes after, with what is under that one. */
  readonly rowId: string;
  /** The task that was added last, also when its row is elsewhere; the one it was opened for before that. */
  readonly lastId: string;
  /** Whether it adds beside the row, and not under it. */
  readonly below: boolean;
}

/** Finds tasks in a group. */
class Listed {
  /** Whether it lists a task. */
  static has({ nodes }: TaskGroup, id: string): boolean {
    return nodes.some(({ task }) => task.id === id);
  }

  /** Where the line for some work is in the group of its task. */
  static spotIn(
    home: TaskGroup,
    work: Extract<RowWork, { readonly kind: "subTask" | "below" }>,
  ): LineSpot {
    const { taskId } = work;
    if (work.kind === "subTask") {
      return { taskId, rowId: taskId, lastId: taskId, below: false };
    }
    const { after: lastId = taskId } = work;
    const rowId = Listed.has(home, lastId) ? lastId : taskId;
    return { taskId, rowId, lastId, below: true };
  }
}

/**
 * Where a task is being typed in a group; null for nowhere. The line follows its task: an urgent
 * sub-task can take it to another group while the next one is typed.
 */
export function useLineIn(
  { key }: TaskGroup,
  groups: readonly TaskGroup[],
): LineSpot | null {
  const work = useContext(RowWorkContext);
  if (work?.kind !== "subTask" && work?.kind !== "below") {
    return null;
  }
  const { taskId, group } = work;
  const holding = groups.filter((each) => Listed.has(each, taskId));
  const home = holding.find((each) => each.key === group) ?? holding[0];
  return home?.key === key ? Listed.spotIn(home, work) : null;
}
