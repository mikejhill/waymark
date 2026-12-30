/** @file Task sort orders shared by the server and every client. */

import type { Task } from "../model/index.ts";
import { OrderKeys } from "../ordering/index.ts";

/** How to sort a list of tasks. */
export type SortMode =
  | "manual"
  | "smart"
  /** As smart does, but what has no date stands on its deadline. */
  | "day"
  /** What to do first: by priority, then the nearest deadline, then the date. */
  | "urgent"
  | "priority"
  /** By the nearest deadline, then as smart does. */
  | "deadline"
  | "name"
  | "created";

/** Puts tasks in order. */
export class TaskSorter {
  static readonly #comparators: Readonly<
    Record<SortMode, readonly ((a: Task, b: Task) => number)[]>
  > = {
    manual: [(a, b) => OrderKeys.compare(a.order, b.order)],
    smart: [
      (a, b) => TaskSorter.#compareDue(a, b),
      (a, b) => a.priority - b.priority,
      (a, b) => TaskSorter.#compareDeadline(a, b),
      (a, b) => OrderKeys.compare(a.order, b.order),
      (a, b) => OrderKeys.compare(a.createdAt, b.createdAt),
    ],
    day: [
      (a, b) =>
        OrderKeys.compare(
          a.due?.date ?? a.deadline ?? "~",
          b.due?.date ?? b.deadline ?? "~",
        ),
      (a, b) => TaskSorter.#compareDue(a, b),
      (a, b) => a.priority - b.priority,
      (a, b) => OrderKeys.compare(a.order, b.order),
      (a, b) => OrderKeys.compare(a.createdAt, b.createdAt),
    ],
    urgent: [
      (a, b) => a.priority - b.priority,
      (a, b) => TaskSorter.#compareDeadline(a, b),
      (a, b) => TaskSorter.#compareDue(a, b),
      (a, b) => OrderKeys.compare(a.order, b.order),
      (a, b) => OrderKeys.compare(a.createdAt, b.createdAt),
    ],
    priority: [
      (a, b) => a.priority - b.priority,
      (a, b) => TaskSorter.#compareDue(a, b),
      (a, b) => TaskSorter.#compareDeadline(a, b),
      (a, b) => OrderKeys.compare(a.order, b.order),
      (a, b) => OrderKeys.compare(a.createdAt, b.createdAt),
    ],
    deadline: [
      (a, b) => TaskSorter.#compareDeadline(a, b),
      (a, b) => TaskSorter.#compareDue(a, b),
      (a, b) => a.priority - b.priority,
      (a, b) => OrderKeys.compare(a.order, b.order),
      (a, b) => OrderKeys.compare(a.createdAt, b.createdAt),
    ],
    name: [(a, b) => a.title.localeCompare(b.title)],
    created: [(a, b) => OrderKeys.compare(a.createdAt, b.createdAt)],
  };

  /** Return a sorted copy of `tasks`; ties fall back to id so the order is stable everywhere. */
  static sort(tasks: readonly Task[], mode: SortMode): Task[] {
    const comparators = TaskSorter.#comparators[mode];
    return [...tasks].sort((a, b) => {
      for (const compare of comparators) {
        const result = compare(a, b);
        if (result !== 0) {
          return result;
        }
      }
      return OrderKeys.compare(a.id, b.id);
    });
  }

  /** Compare due dates and times; tasks without a date sort last. */
  static #compareDue(a: Task, b: Task): number {
    const left = a.due === null ? "~" : `${a.due.date} ${a.due.time ?? "~"}`;
    const right = b.due === null ? "~" : `${b.due.date} ${b.due.time ?? "~"}`;
    return OrderKeys.compare(left, right);
  }

  /** Compare deadlines; tasks without one sort last. */
  static #compareDeadline(a: Task, b: Task): number {
    return OrderKeys.compare(a.deadline ?? "~", b.deadline ?? "~");
  }
}
