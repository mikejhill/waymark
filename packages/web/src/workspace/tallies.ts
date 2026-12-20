/** @file Counts shown on task rows, made once for each change rather than once for each row. */

import type { WorkspaceState } from "@waymark/sync";

/** A task's sub-tasks, deleted ones left out. */
export interface SubTaskCount {
  readonly all: number;
  readonly done: number;
}

const NONE: SubTaskCount = { all: 0, done: 0 };

// A change makes a new map, so each map is counted once.
const subTasks = new WeakMap<
  WorkspaceState["task"],
  ReadonlyMap<string, SubTaskCount>
>();
const comments = new WeakMap<
  WorkspaceState["comment"],
  ReadonlyMap<string, number>
>();

/** Count the sub-tasks of every task. */
function tallySubTasks(
  tasks: WorkspaceState["task"],
): ReadonlyMap<string, SubTaskCount> {
  const counts = new Map<string, SubTaskCount>();
  for (const { parentId, deletedAt, completedAt } of tasks.values()) {
    if (parentId !== null && deletedAt === null) {
      const { all, done } = counts.get(parentId) ?? NONE;
      counts.set(parentId, {
        all: all + 1,
        done: done + (completedAt === null ? 0 : 1),
      });
    }
  }
  return counts;
}

/** Count the comments of every task. */
function tallyComments(
  all: WorkspaceState["comment"],
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const { taskId, deletedAt } of all.values()) {
    if (taskId !== null && deletedAt === null) {
      counts.set(taskId, (counts.get(taskId) ?? 0) + 1);
    }
  }
  return counts;
}

/** How many sub-tasks a task has, and how many of them are done. */
export function subTaskCount(
  state: WorkspaceState,
  taskId: string,
): SubTaskCount {
  const counts = subTasks.get(state.task) ?? tallySubTasks(state.task);
  subTasks.set(state.task, counts);
  return counts.get(taskId) ?? NONE;
}

/** How many comments a task has. */
export function commentCountOf(state: WorkspaceState, taskId: string): number {
  const counts = comments.get(state.comment) ?? tallyComments(state.comment);
  comments.set(state.comment, counts);
  return counts.get(taskId) ?? 0;
}
