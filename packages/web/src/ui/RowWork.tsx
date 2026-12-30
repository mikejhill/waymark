/** @file What is being typed in a row of a list now, for the rows to know (P1). */

import { createContext, useContext } from "react";

import type { TaskGroup } from "../workspace/index.ts";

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

/**
 * The task in a group that a sub-task is being typed for; null for none. The line follows its task:
 * an urgent sub-task can take it to another group while the next one is typed.
 */
export function useSubTaskIn(
  { key }: TaskGroup,
  groups: readonly TaskGroup[],
): string | null {
  const work = useContext(RowWorkContext);
  if (work?.kind !== "subTask") {
    return null;
  }
  const holding = groups.filter(({ nodes }) =>
    nodes.some(({ task }) => task.id === work.taskId),
  );
  const home =
    holding.find((group) => group.key === work.group) ?? holding.at(0);
  return home?.key === key ? work.taskId : null;
}
