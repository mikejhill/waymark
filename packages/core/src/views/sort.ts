/** @file Task sort orders shared by the server and every client. */

import { compareKeys } from "../ordering/index.js";
import type { Task } from "../model/index.js";

/** How to sort a list of tasks. */
export type SortMode = "manual" | "smart" | "priority" | "name" | "created";

/** Compare due dates and times; tasks without a date sort last. */
function compareDue(a: Task, b: Task): number {
  const left = a.due === null ? "~" : `${a.due.date} ${a.due.time ?? "~"}`;
  const right = b.due === null ? "~" : `${b.due.date} ${b.due.time ?? "~"}`;
  return compareKeys(left, right);
}

/** Compare deadlines; tasks without one sort last. */
function compareDeadline(a: Task, b: Task): number {
  return compareKeys(a.deadline ?? "~", b.deadline ?? "~");
}

const COMPARATORS: Readonly<
  Record<SortMode, readonly ((a: Task, b: Task) => number)[]>
> = {
  manual: [(a, b) => compareKeys(a.order, b.order)],
  smart: [
    compareDue,
    (a, b) => a.priority - b.priority,
    compareDeadline,
    (a, b) => compareKeys(a.order, b.order),
    (a, b) => compareKeys(a.createdAt, b.createdAt),
  ],
  priority: [(a, b) => a.priority - b.priority, compareDue],
  name: [(a, b) => a.title.localeCompare(b.title)],
  created: [(a, b) => compareKeys(a.createdAt, b.createdAt)],
};

/** Return a sorted copy of `tasks`; ties fall back to id so the order is stable everywhere. */
export function sortTasks(tasks: readonly Task[], mode: SortMode): Task[] {
  const comparators = COMPARATORS[mode];
  return [...tasks].sort((a, b) => {
    for (const compare of comparators) {
      const result = compare(a, b);
      if (result !== 0) {
        return result;
      }
    }
    return compareKeys(a.id, b.id);
  });
}
