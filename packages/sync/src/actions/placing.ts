/** @file Putting a task somewhere: in a project, a section, or under another task, at a place among its siblings. */

import { OrderKeys, type Task } from "@waymark/core";

import type { Command } from "../commands.ts";
import { updateTask, type ActionContext } from "./actions.ts";

/** Where a task sits among its siblings. */
export interface Spot {
  readonly projectId: string;
  readonly sectionId: string | null;
  readonly parentId: string | null;
}

/** Open, live tasks in a spot, in manual order, leaving one task out. */
export function siblingsAt(
  context: ActionContext,
  spot: Spot,
  except: string,
): Task[] {
  return [...context.state.task.values()]
    .filter(
      (task) =>
        task.id !== except &&
        task.deletedAt === null &&
        task.completedAt === null &&
        task.projectId === spot.projectId &&
        task.sectionId === spot.sectionId &&
        task.parentId === spot.parentId,
    )
    .sort(
      (a, b) =>
        OrderKeys.compare(a.order, b.order) || OrderKeys.compare(a.id, b.id),
    );
}

/** Something with a place among its siblings. */
export interface Ordered {
  readonly id: string;
  readonly order: string;
}

/**
 * An order key that puts an item right before one of its siblings, or last, and new keys for
 * the siblings after it that have the same key as the one before, as two devices can give them.
 */
export function keyBefore<T extends Ordered>(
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

/** Commands giving siblings new keys. */
export function makeRoom(
  context: ActionContext,
  moved: ReturnType<typeof keyBefore<Task>>["moved"],
): Command[] {
  return moved.flatMap(({ item, order }) =>
    updateTask(context, item, { order }),
  );
}

/** Commands putting a task at a spot, before a sibling or last, with its sub-tasks following. */
export function placeAt(
  context: ActionContext,
  task: Task,
  spot: Spot,
  beforeId: string | null,
): Command[] {
  const { order, moved } = keyBefore(
    siblingsAt(context, spot, task.id),
    beforeId,
  );
  return [
    ...makeRoom(context, moved),
    ...updateTask(context, task, { ...spot, order }),
  ];
}
