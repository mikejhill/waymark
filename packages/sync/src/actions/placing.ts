/** @file Putting a task somewhere: in a project, a section, or under another task, at a place among its siblings. */

import { Comparison } from "@waymark/core";
import { OrderKeys, type Task } from "@waymark/core";

import type { Command } from "../commands.ts";
import type { ActionContext } from "./action-context.ts";
import { TaskActions } from "./task-actions.ts";

/** Where a task sits among its siblings. */
export interface Spot {
  readonly projectId: string;
  readonly sectionId: string | null;
  readonly parentId: string | null;
}

/** Something with a place among its siblings. */
export interface Ordered {
  readonly id: string;
  readonly order: string;
}

/** Puts things between others. */
export class Placing {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /**
   * An order key that puts an item right before one of its siblings, or last, and new keys for
   * the siblings after it that have the same key as the one before, as two devices can give them.
   */
  static keyBefore<T extends Ordered>(
    siblings: readonly T[],
    beforeId: string | null,
  ): { order: string; moved: { item: T; order: string }[] } {
    const index =
      beforeId === null
        ? siblings.length
        : siblings.findIndex(({ id }) => id === beforeId);
    const at = index === -1 ? siblings.length : index;
    const lower = siblings[at - 1]?.order ?? null;
    const tied = siblings
      .slice(at)
      .filter((item) => lower !== null && item.order <= lower);
    const upper = siblings[at + tied.length]?.order ?? null;
    const [order = "", ...rest] = OrderKeys.manyBetween(
      lower,
      upper,
      tied.length + 1,
    );
    const moved = tied.map((item, place) => ({
      item,
      order: rest[place] ?? order,
    }));
    return { order, moved };
  }

  /** Open, live tasks in a spot, in manual order, leaving one task out. */
  siblingsAt(spot: Spot, except: string): Task[] {
    return [...this.#context.state.task.values()]
      .filter(
        (task) =>
          task.id !== except &&
          task.deletedAt === null &&
          task.completedAt === null &&
          task.projectId === spot.projectId &&
          task.sectionId === spot.sectionId &&
          task.parentId === spot.parentId,
      )
      .sort((a, b) =>
        Comparison.first(
          OrderKeys.compare(a.order, b.order),
          OrderKeys.compare(a.id, b.id),
        ),
      );
  }

  /** Commands giving siblings new keys. */
  makeRoom(
    moved: ReturnType<typeof Placing.keyBefore<Task>>["moved"],
  ): Command[] {
    return moved.flatMap(({ item, order }) =>
      new TaskActions(this.#context).update(item, { order }),
    );
  }

  /** Commands putting a task at a spot, before a sibling or last, with its sub-tasks following. */
  placeAt(task: Task, spot: Spot, beforeId: string | null): Command[] {
    const { order, moved } = Placing.keyBefore(
      this.siblingsAt(spot, task.id),
      beforeId,
    );
    return [
      ...this.makeRoom(moved),
      ...new TaskActions(this.#context).update(task, { ...spot, order }),
    ];
  }
}
