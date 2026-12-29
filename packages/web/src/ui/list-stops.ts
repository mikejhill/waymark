/** @file What the arrows go through in a list. */

import type { Task } from "@waymark/core";

import {
  AddPlaces,
  Views,
  type AddLines,
  type ResolvedView,
  type TaskGroup,
} from "../workspace/index.ts";
import { AddStops } from "./add-stops.ts";
import { GroupLists } from "./group-lists.ts";

/** What the keys stop at in a list: a task, the heading of a group, or a line that adds tasks. */
export type Stop =
  | {
      readonly kind: "task";
      readonly task: Task;
      /** Whether it has sub-tasks in the list, to hide or show. */
      readonly isParent?: boolean;
    }
  | { readonly kind: "heading"; readonly group: TaskGroup }
  /** The key is that of the group it adds to, or {@link AddStops.own}. */
  | { readonly kind: "add"; readonly key: string };

/** What the arrows go through in a list. */
export class ListStops {
  /** Whether a layout shows a group; a table leaves out empty sections, and a list what is not one. */
  static isGroupShown(
    { nodes, sectionId, standing, count = 0 }: TaskGroup,
    layout: "list" | "board" | "table",
  ): boolean {
    return (
      // What is under a folded project is left out, but still counted.
      nodes.length > 0 ||
      count > 0 ||
      layout === "board" ||
      (layout === "list" && (sectionId !== null || standing === true))
    );
  }

  /** The stops of a list, a board, or a table, in order; a task in several groups is one stop. */
  static of(
    view: ResolvedView,
    layout: "list" | "board" | "table",
    lines: AddLines = AddPlaces.none,
  ): readonly Stop[] {
    const seen = new Set<string>();
    const shown = view.groups.filter((group) =>
      ListStops.isGroupShown(group, layout),
    );
    const own: Stop[] = lines.own ? [{ kind: "add", key: AddStops.own }] : [];
    const parts = shown.map((group): Stop[] => {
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
        ...(ListStops.hasLine(group, layout, lines)
          ? [{ kind: "add", key: group.key } as const]
          : []),
      ];
    });
    // Where the view's own line is drawn.
    const end = layout === "list" ? GroupLists.endOfLoose(shown) : parts.length;
    return [...parts.slice(0, end).flat(), ...own, ...parts.slice(end).flat()];
  }

  /** Whether a group ends in a line that adds to it: not in a table, which has one under it, nor while it is folded. */
  static hasLine(
    group: TaskGroup,
    layout: "list" | "board" | "table",
    lines: AddLines,
  ): boolean {
    return (
      layout !== "table" &&
      group.fold?.folded !== true &&
      lines.groups.has(group.key)
    );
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
