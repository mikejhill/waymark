/** @file How urgent a task is with all that is under it. */

import { TaskSorter, type SortMode, type Task } from "@waymark/core";

/** Finds how urgent a task is with all that is under it. */
export class Urgency {
  /**
   * A task as urgent as the most urgent of it and its sub-tasks: with the highest priority, the
   * earliest date, and the earliest deadline among them. It decides where the task is listed, and is never shown.
   */
  static of(task: Task, under: readonly Task[]): Task {
    if (under.length === 0) {
      return task;
    }
    const all = [task, ...under];
    // The first in the order that begins with a field has the most urgent of it; none sorts last.
    const first = (order: SortMode): Task =>
      TaskSorter.sort(all, order)[0] ?? task;
    return {
      ...task,
      due: first("smart").due,
      priority: first("priority").priority,
      deadline: first("deadline").deadline,
    };
  }
}
