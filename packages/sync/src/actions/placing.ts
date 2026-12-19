/** @file Putting a task somewhere: in a project, a section, or under another task, at a place among its siblings. */

import { compareKeys, keyBetween, type Task } from "@waymark/core";

import type { Command } from "../commands.js";
import { updateTask, type ActionContext } from "./actions.js";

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
    .sort((a, b) => compareKeys(a.order, b.order) || compareKeys(a.id, b.id));
}

/**
 * An order key that puts a task right before another sibling, or last, and new keys for the
 * siblings after it that have the same key as the one before, as two devices can give them.
 */
export function keyBefore(
  siblings: readonly Task[],
  beforeId: string | null,
): { order: string; moved: { task: Task; order: string }[] } {
  const index =
    beforeId === null
      ? siblings.length
      : siblings.findIndex((task) => task.id === beforeId);
  const at = index === -1 ? siblings.length : index;
  const lower = siblings[at - 1]?.order ?? null;
  const tied = siblings
    .slice(at)
    .filter((task) => lower !== null && task.order <= lower);
  const upper = siblings[at + tied.length]?.order ?? null;
  const order = keyBetween(lower, upper);
  let last = order;
  const moved = tied.map((task) => {
    last = keyBetween(last, upper);
    return { task, order: last };
  });
  return { order, moved };
}

/** Commands giving siblings new keys. */
export function makeRoom(
  context: ActionContext,
  moved: ReturnType<typeof keyBefore>["moved"],
): Command[] {
  return moved.flatMap(({ task, order }) =>
    updateTask(context, task, { order }),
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
