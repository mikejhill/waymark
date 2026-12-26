/** @file Where a dragged task lands in a group. */

import type { DragEvent } from "react";

import type { TaskGroup } from "../workspace/index.ts";

/** Where a dragged task lands in a group. */
export class GroupDrops {
  /** The task a drop lands before: the row under the pointer, or the one after it. */
  static beforeIdOf(event: DragEvent, group: TaskGroup): string | null {
    const under = GroupDrops.#rowUnder(event);
    if (under === null) {
      return null;
    }
    if (!under.lower) {
      return under.id;
    }
    const index = group.nodes.findIndex((node) => node.task.id === under.id);
    const depth = group.nodes[index]?.depth ?? 0;
    const next = group.nodes
      .slice(index + 1)
      .find((node) => node.depth <= depth);
    return next?.task.id ?? null;
  }

  /** The task a drag is over and whether the pointer is in its lower half. */
  static #rowUnder(event: DragEvent): { id: string; lower: boolean } | null {
    const target = event.target instanceof Element ? event.target : null;
    const row = target?.closest<HTMLElement>("li.task");
    const id = row?.dataset["taskId"];
    if (row === null || row === undefined || id === undefined) {
      return null;
    }
    const box = row.getBoundingClientRect();
    return { id, lower: event.clientY > box.top + box.height / 2 };
  }
}
