/** @file The headings of a list as stops for the keys, beside the tasks (P5). */

import type { Task } from "@waymark/core";
import { flushSync } from "react-dom";

import {
  acceptsTasks,
  headingOf,
  moveSection,
  EntityActions,
  type ResolvedView,
  type TaskGroup,
} from "../workspace/index.ts";
import type { Controller } from "./controller.ts";
import { askForMenu } from "./reach-field.ts";

/** What the keys stop at in a list: a task, or the heading of a group. */
export type Stop =
  | {
      readonly kind: "task";
      readonly task: Task;
      /** Whether it has sub-tasks in the list, to hide or show. */
      readonly isParent?: boolean;
    }
  | { readonly kind: "heading"; readonly group: TaskGroup };

/** Whether a group's heading is drawn: always, but for empty groups that are not a section or a board's column. */
function hasHeading(
  group: TaskGroup,
  groups: readonly TaskGroup[],
  layout: "list" | "board" | "table",
): boolean {
  return headingOf(group, groups) !== null && isGroupShown(group, layout);
}

/** Whether a layout shows a group; a table leaves out empty sections, and a list what is not one. */
export function isGroupShown(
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
export function stopsIn(
  view: ResolvedView,
  layout: "list" | "board" | "table",
): readonly Stop[] {
  const seen = new Set<string>();
  return view.groups.flatMap((group): Stop[] => {
    const heading: Stop[] = hasHeading(group, view.groups, layout)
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

/** Where a heading says which group it is for. */
const HEADING = "[data-heading-stop]";

/** The key of the group whose heading has the focus itself, for keys that change it. */
export function focusedHeading(): string | null {
  const focused = document.activeElement;
  return focused instanceof HTMLElement && focused.matches(HEADING)
    ? (focused.dataset["headingStop"] ?? null)
    : null;
}

/** The key of the group whose heading the focus is in, for the arrows to go on from. */
export function headingAround(): string | null {
  const heading = document.activeElement?.closest<HTMLElement>(HEADING);
  return heading?.dataset["headingStop"] ?? null;
}

/** The heading of a group. */
function headingFor(key: string): HTMLElement | null {
  return document.querySelector(`[data-heading-stop="${CSS.escape(key)}"]`);
}

/** Go to a group's heading. */
export function landOnHeading(key: string): void {
  const heading = headingFor(key);
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: "nearest" });
}

/** Take the focus from a heading, once a task has the keys. */
export function leaveHeading(): void {
  if (
    focusedHeading() !== null &&
    document.activeElement instanceof HTMLElement
  ) {
    document.activeElement.blur();
  }
}

/** What the keys do with a section whose heading has the focus; nothing with another heading. */
export interface SectionKeys {
  readonly rename: (id: string) => void;
  readonly move: (id: string, step: -1 | 1) => void;
  /** Delete it. */
  readonly remove: (id: string) => void;
}

/**
 * The keys of a section.
 * @param goOn - Told before a section is gone, to give what comes after it the keys.
 */
export function sectionKeys(
  controller: Controller,
  goOn: (id: string) => void,
): SectionKeys {
  /** The section's name, or null for one the reader may not change. */
  const changeable = (id: string): string | null => {
    const { state } = controller.context();
    const section = state.section.get(id);
    return section !== undefined && acceptsTasks(state, section.projectId)
      ? section.name
      : null;
  };
  return {
    rename: (id) => {
      if (changeable(id) === null) {
        return;
      }
      const heading = headingFor(id);
      const name = heading?.querySelector<HTMLElement>(".heading-name");
      if (name === null) {
        // In a table the name is only text; the menu has a field for it, which comes first.
        flushSync(() => {
          askForMenu(heading);
        });
        document
          .querySelector<HTMLElement>(".context-menu .menu-item")
          ?.click();
      } else {
        name?.click();
      }
    },
    move: (id, step) => {
      const name = changeable(id);
      if (name === null) {
        return;
      }
      // Drawn at once, as the heading can lose the focus when it moves.
      flushSync(() => {
        controller.run(
          moveSection(controller.context(), id, step),
          `Moved ${name}`,
          { silent: true },
        );
      });
      landOnHeading(id);
    },
    remove: (id) => {
      const name = changeable(id);
      if (name === null) {
        return;
      }
      const commands = new EntityActions(controller.context()).trash(
        "section",
        id,
      );
      goOn(id);
      controller.run(commands, `Deleted ${name}`);
    },
  };
}
