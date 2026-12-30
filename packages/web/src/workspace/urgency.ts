/** @file How urgent a task is with all that is under it. */

import { TaskSorter, type Task } from "@waymark/core";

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
    // Each is the first in the order that begins with it; none of the dates sorts last.
    const [{ due } = task] = TaskSorter.sort(all, "smart");
    const [{ priority } = task] = TaskSorter.sort(all, "priority");
    const deadline = all.reduce<Task["deadline"]>(
      (first, { deadline: other }) =>
        first === null || (other !== null && other < first) ? other : first,
      null,
    );
    return { ...task, due, priority, deadline };
  }
}
