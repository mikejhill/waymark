/** @file The tasks selected together. */

import type { Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

/** Finds the tasks that are selected, one or several. */
export class MarkedTasks {
  static readonly none: ReadonlySet<string> = new Set();

  /** A copy of a set with one id added, or removed if it was there. */
  static toggled(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
    const next = new Set(set);
    if (!next.delete(id)) {
      next.add(id);
    }
    return next;
  }

  /** The marked tasks of those in sight. One shown in two groups, such as under each of its labels, is still marked once. */
  static among(
    visible: readonly Task[],
    marks: ReadonlySet<string>,
  ): readonly Task[] {
    return [
      ...new Map(
        visible
          .filter((task) => marks.has(task.id))
          .map((task) => [task.id, task]),
      ).values(),
    ];
  }

  /** The selected task: one in the list, or the open one or a sub-task of it, which the list may not show. */
  static selected(
    id: string | null,
    visible: readonly Task[],
    openId: string | null,
    state: WorkspaceState,
  ): Task | undefined {
    if (id === null) {
      return undefined;
    }
    const task = state.task.get(id);
    const inPanel =
      openId !== null &&
      (id === openId || task?.parentId === openId) &&
      task?.deletedAt === null &&
      task.completedAt === null;
    return (
      visible.find((each) => each.id === id) ?? (inPanel ? task : undefined)
    );
  }

  /** The task that something is for when it names none: the selected one, or else the open one. */
  static atHand(
    selected: Task | undefined,
    openId: string | null,
    state: WorkspaceState,
  ): Task | undefined {
    return selected ?? state.task.get(openId ?? "");
  }
}
