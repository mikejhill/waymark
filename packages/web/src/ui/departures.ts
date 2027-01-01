/** @file Tasks on their way out of a list. */

import type { Task } from "@waymark/core";
import type { Command, WorkspaceState } from "@waymark/sync";

/** The tasks on their way out, as they were before. */
export type LeavingTasks = ReadonlyMap<string, Task>;

/** Finds the tasks on their way out of a list, and keeps them in it that long. */
export class Departures {
  /** How long a completed task usually stays, as long as its animation in the stylesheet. */
  static readonly leaveMs = 300;
  static readonly none: LeavingTasks = new Map();

  /** The tasks that were there before a change and are in the Trash after it. */
  static deleted(
    { task: before }: WorkspaceState,
    { task: after }: WorkspaceState,
  ): readonly Task[] {
    return before === after
      ? []
      : [...before.values()].filter(
          ({ id, deletedAt }) =>
            deletedAt === null && (after.get(id)?.deletedAt ?? null) !== null,
        );
  }

  /**
   * The open tasks that commands complete, with the sub-tasks that went with them. A task that
   * repeats leaves too, though only to come back on its next day; its sub-tasks stay open.
   */
  static completedBy(
    commands: readonly Command[],
    before: WorkspaceState,
    after: WorkspaceState,
  ): Task[] {
    const ids = new Set(
      commands.flatMap((command) =>
        command.type === "complete" ? [command.taskId] : [],
      ),
    );
    const goes = ({ id }: Task): boolean =>
      ids.has(id) || (after.task.get(id)?.completedAt ?? null) !== null;
    return ids.size === 0
      ? []
      : [...before.task.values()].filter(
          (task) => task.completedAt === null && goes(task),
        );
  }

  /** The state a list is drawn from: tasks on their way out are still as they were. */
  static withLeaving(
    state: WorkspaceState,
    leaving: LeavingTasks,
  ): WorkspaceState {
    return leaving.size === 0
      ? state
      : { ...state, task: new Map([...state.task, ...leaving]) };
  }
}
