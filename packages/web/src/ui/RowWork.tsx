/** @file What is being typed in a row of a list now, for the rows to know (P1). */

import { createContext, useContext } from "react";

/** What is being typed, and in which row: a task can be in several groups. */
export interface RowWork {
  readonly kind: "title" | "subTask";
  readonly taskId: string;
  /** The key of the group the row is in. */
  readonly group: string;
}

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

/** The task in a group that a sub-task is being typed for; null for none. */
export function useSubTaskIn(group: string): string | null {
  const work = useContext(RowWorkContext);
  return work?.kind === "subTask" && work.group === group ? work.taskId : null;
}
