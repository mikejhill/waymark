/** @file The daily plan: what is overdue and what is for today in the account's time zone. */

import { Dates, OrderKeys, TaskSorter, type Task } from "@waymark/core";

import { ReadingContexts } from "./actions/context.ts";
import type { WorkspaceState } from "./state.ts";

/** The tasks a day starts with. */
export interface DailyPlan {
  /** Planned for before today, or past their deadline; the most urgent first. */
  readonly overdue: readonly Task[];
  /** Planned for today, or with their deadline today; the most urgent first. */
  readonly today: readonly Task[];
}

/** Picks the tasks for a day. */
export class Planner {
  /** After every date. */
  static readonly never = "~";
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

  /** The day a task needs a look: its date or its deadline, whichever comes first; after every date without either. */
  static dayOf({ due, deadline }: Task): string {
    const days = [due?.date, deadline].filter(
      (day) => day !== undefined && day !== null,
    );
    return days.sort((a, b) => OrderKeys.compare(a, b))[0] ?? Planner.never;
  }

  /** The plan for the day that `now` falls on. */
  plan(now: Date): DailyPlan {
    const today = Dates.format(new ReadingContexts(this.#state).localDate(now));
    const due = TaskSorter.sort(
      [...this.#state.task.values()].filter(
        (task) =>
          Planner.dayOf(task) <= today &&
          this.isActive(task) &&
          this.isMine(task),
      ),
      "urgent",
    );
    return {
      overdue: due.filter((task) => Planner.dayOf(task) < today),
      today: due.filter((task) => Planner.dayOf(task) === today),
    };
  }
}
