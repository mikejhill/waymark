/** @file The daily plan: what is overdue and what is due today in the account's time zone. */

import { Comparison } from "@waymark/core";
import { OrderKeys, Dates, type Task } from "@waymark/core";

import { ReadingContexts } from "./actions/context.ts";
import type { WorkspaceState } from "./state.ts";

/** The tasks a day starts with. */
export interface DailyPlan {
  /** Due before today, oldest first. */
  readonly overdue: readonly Task[];
  /** Due today: timed tasks in order, then the rest by priority. */
  readonly today: readonly Task[];
}

/** Picks the tasks for a day. */
export class Planner {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** True when a task is open, not in the trash, and in a project in use. */
  isActive(task: Task): boolean {
    const project = this.#state.project.get(task.projectId);
    return (
      task.completedAt === null &&
      task.deletedAt === null &&
      project?.deletedAt === null &&
      project.archivedAt === null
    );
  }

  /** True unless the task is for someone else, so its dates matter to this user. */
  isMine(task: Task): boolean {
    const assignee = task.assigneeId ?? null;
    return assignee === null || assignee === this.#state.userId;
  }

  /** The plan for the day that `now` falls on. */
  plan(now: Date): DailyPlan {
    const today = Dates.format(new ReadingContexts(this.#state).localDate(now));
    const due = [...this.#state.task.values()]
      .filter(
        (task) =>
          task.due !== null &&
          task.due.date <= today &&
          this.isActive(task) &&
          this.isMine(task),
      )
      .sort((a, b) =>
        Comparison.first(
          OrderKeys.compare(Planner.#dueKey(a), Planner.#dueKey(b)),
          OrderKeys.compare(a.order, b.order),
        ),
      );
    return {
      overdue: due.filter((task) => task.due?.date !== today),
      today: due.filter((task) => task.due?.date === today),
    };
  }

  /** Where a due task sorts: by date, then time with untimed ones last, then priority. */
  static #dueKey(task: Task): string {
    const date = task.due?.date ?? "";
    return `${date} ${task.due?.time ?? "24:00"} ${String(task.priority)}`;
  }
}
