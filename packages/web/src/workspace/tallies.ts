/** @file Counts shown on task rows, made once for each change rather than once for each row. */

import type { WorkspaceState } from "@waymark/sync";

/** A task's sub-tasks, deleted ones left out. */
export interface SubTaskCount {
  readonly all: number;
  readonly done: number;
}

/** Counts sub-tasks and comments, once for each state of the workspace. */
export class Tallies {
  static readonly #none: SubTaskCount = { all: 0, done: 0 };
  // A change makes a new map, so each map is counted once.
  static readonly #subTaskTallies = new WeakMap<
    WorkspaceState["task"],
    ReadonlyMap<string, SubTaskCount>
  >();
  static readonly #commentTallies = new WeakMap<
    WorkspaceState["comment"],
    ReadonlyMap<string, number>
  >();

  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** How many sub-tasks a task has, and how many of them are done. */
  subTaskCount(taskId: string): SubTaskCount {
    const counts =
      Tallies.#subTaskTallies.get(this.#state.task) ??
      Tallies.#tallySubTasks(this.#state.task);
    Tallies.#subTaskTallies.set(this.#state.task, counts);
    return counts.get(taskId) ?? Tallies.#none;
  }

  /** How many comments a task has. */
  commentCount(taskId: string): number {
    const counts =
      Tallies.#commentTallies.get(this.#state.comment) ??
      Tallies.#tallyComments(this.#state.comment);
    Tallies.#commentTallies.set(this.#state.comment, counts);
    return counts.get(taskId) ?? 0;
  }

  /** Count the sub-tasks of every task. */
  static #tallySubTasks(
    tasks: WorkspaceState["task"],
  ): ReadonlyMap<string, SubTaskCount> {
    const counts = new Map<string, SubTaskCount>();
    for (const { parentId, deletedAt, completedAt } of tasks.values()) {
      if (parentId !== null && deletedAt === null) {
        const { all, done } = counts.get(parentId) ?? Tallies.#none;
        counts.set(parentId, {
          all: all + 1,
          done: done + (completedAt === null ? 0 : 1),
        });
      }
    }
    return counts;
  }

  /** Count the comments of every task. */
  static #tallyComments(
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
}
