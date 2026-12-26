/** @file The daily plan: what is overdue and what is due today in the account's time zone. */

import { OrderKeys, Dates, type Task } from "@waymark/core";

import { localDate } from "./actions/context.ts";
import type { WorkspaceState } from "./state.ts";

/** The tasks a day starts with. */
export interface DailyPlan {
  /** Due before today, oldest first. */
  readonly overdue: readonly Task[];
  /** Due today: timed tasks in order, then the rest by priority. */
  readonly today: readonly Task[];
}

/** True when a task is open, not in the trash, and in a project in use. */
export function isActiveTask(state: WorkspaceState, task: Task): boolean {
  const project = state.project.get(task.projectId);
  return (
    task.completedAt === null &&
    task.deletedAt === null &&
    project?.deletedAt === null &&
    project.archivedAt === null
  );
}

/** True unless the task is for someone else, so its dates matter to this user. */
export function isMine(state: WorkspaceState, task: Task): boolean {
  const assignee = task.assigneeId ?? null;
  return assignee === null || assignee === state.userId;
}

/** Where a due task sorts: by date, then time with untimed ones last, then priority. */
function dueKey(task: Task): string {
  const date = task.due?.date ?? "";
  return `${date} ${task.due?.time ?? "24:00"} ${String(task.priority)}`;
}

/** The plan for the day that `now` falls on. */
export function planFor(state: WorkspaceState, now: Date): DailyPlan {
  const today = Dates.format(localDate(state, now));
  const due = [...state.task.values()]
    .filter(
      (task) =>
        task.due !== null &&
        task.due.date <= today &&
        isActiveTask(state, task) &&
        isMine(state, task),
    )
    .sort(
      (a, b) =>
        OrderKeys.compare(dueKey(a), dueKey(b)) ||
        OrderKeys.compare(a.order, b.order),
    );
  return {
    overdue: due.filter((task) => task.due?.date !== today),
    today: due.filter((task) => task.due?.date === today),
  };
}
