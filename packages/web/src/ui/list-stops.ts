/** @file What the arrows go through in a list. */

import type { Task } from "@waymark/core";

import {
  Views,
  type ResolvedView,
  type TaskGroup,
} from "../workspace/index.ts";

/** What the keys stop at in a list: a task, or the heading of a group. */
export type Stop =
  | {
      readonly kind: "task";
      readonly task: Task;
      /** Whether it has sub-tasks in the list, to hide or show. */
      readonly isParent?: boolean;
    }
  | { readonly kind: "heading"; readonly group: TaskGroup };

/** What the arrows go through in a list. */
export class ListStops {
  /** Whether a layout shows a group; a table leaves out empty sections, and a list what is not one. */
  static isGroupShown(
    { nodes, sectionId, count = 0 }: TaskGroup,
    layout: "list" | "board" | "table",
  ): boolean {
    return (
      // What is under a folded project is left out, but still counted.
      nodes.length > 0 ||
      count > 0 ||
      layout === "board" ||
      (layout === "list" && sectionId !== null)
    );
  }

  /** The stops of a list, a board, or a table, in order; a task in several groups is one stop. */
  static of(
    view: ResolvedView,
    layout: "list" | "board" | "table",
  ): readonly Stop[] {
    const seen = new Set<string>();
    return view.groups.flatMap((group): Stop[] => {
      const heading: Stop[] = ListStops.#hasHeading(group, view.groups, layout)
        ? [{ kind: "heading", group }]
        : [];
      // A board shows sub-tasks only as a number on their parent.
      const rows =
        group.fold?.folded === true
          ? []
          : group.nodes.filter(
              ({ task, depth }) =>
                !(layout === "board" && depth > 0) &&
                seen.size < seen.add(task.id).size,
            );
      return [
        ...heading,
        ...rows.map(({ task, isParent = false }): Stop => ({
          kind: "task",
          task,
          isParent: isParent && layout !== "board",
        })),
      ];
    });
  }

  /** Whether a group's heading is drawn: always, but for empty groups that are not a section or a board's column. */
  static #hasHeading(
    group: TaskGroup,
    groups: readonly TaskGroup[],
    layout: "list" | "board" | "table",
  ): boolean {
    return (
      Views.headingOf(group, groups) !== null &&
      ListStops.isGroupShown(group, layout)
    );
  }
}
