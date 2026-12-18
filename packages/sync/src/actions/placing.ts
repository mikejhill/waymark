/** @file Putting a task somewhere: in a project, a section, or under another task, at a place among its siblings. */

import { compareKeys, keyBetween, type Task } from "@waymark/core";

import type { Command } from "../commands.js";
import { moveDescendants, updateTask, type ActionContext } from "./actions.js";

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
    .sort((a, b) => compareKeys(a.order, b.order));
}

/** An order key that puts a task right before another sibling, or last. */
export function keyBefore(
  siblings: readonly Task[],
  beforeId: string | null,
): string {
  const index =
    beforeId === null
      ? siblings.length
      : siblings.findIndex((task) => task.id === beforeId);
  const at = index === -1 ? siblings.length : index;
  return keyBetween(
    siblings[at - 1]?.order ?? null,
    siblings[at]?.order ?? null,
  );
}

/** Commands putting a task at a spot, before a sibling or last, with its sub-tasks following. */
export function placeAt(
  context: ActionContext,
  task: Task,
  spot: Spot,
  beforeId: string | null,
): Command[] {
  const order = keyBefore(siblingsAt(context, spot, task.id), beforeId);
  return [
    ...updateTask(context, task, { ...spot, order }),
    ...moveDescendants(context, task, spot.projectId),
  ];
}
