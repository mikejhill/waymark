/** @file The heading of a section as a stop for the keys, beside the tasks (P5). */

import { flushSync } from "react-dom";

import type { Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import {
  acceptsTasks,
  isFolded,
  moveSection,
  toggleFold,
  trash,
  type ResolvedView,
} from "../workspace/index.js";
import type { Controller } from "./controller.js";
import { askForMenu } from "./reach-field.js";

/** What the keys stop at in a list: a task, or the heading of a section. */
export type Stop =
  | { readonly kind: "task"; readonly task: Task }
  | { readonly kind: "section"; readonly id: string };

/** The stops of a list, a board, or a table, in order; a task in several groups is one stop. */
export function stopsIn(
  view: ResolvedView,
  state: WorkspaceState,
  layout: "list" | "board" | "table",
): readonly Stop[] {
  const seen = new Set<string>();
  return view.groups.flatMap((group): Stop[] => {
    const { sectionId, nodes } = group;
    // A table leaves out empty sections, and a board shows sub-tasks only as a number on their parent.
    const heading: Stop[] =
      sectionId === null || (layout === "table" && nodes.length === 0)
        ? []
        : [{ kind: "section", id: sectionId }];
    const rows = isFolded(state, group)
      ? []
      : nodes.filter(
          ({ task, depth }) =>
            !(layout === "board" && depth > 0) &&
            seen.size < seen.add(task.id).size,
        );
    return [
      ...heading,
      ...rows.map(({ task }): Stop => ({ kind: "task", task })),
    ];
  });
}

/** Where a heading says which section it is for. */
const HEADING = "[data-section-stop]";

/** The section whose heading has the focus itself, for keys that change it. */
export function focusedSection(): string | null {
  const focused = document.activeElement;
  return focused instanceof HTMLElement && focused.matches(HEADING)
    ? (focused.dataset["sectionStop"] ?? null)
    : null;
}

/** The section whose heading the focus is in, for the arrows to go on from. */
export function sectionAround(): string | null {
  const heading = document.activeElement?.closest<HTMLElement>(HEADING);
  return heading?.dataset["sectionStop"] ?? null;
}

/** The heading of a section. */
function headingFor(id: string): HTMLElement | null {
  return document.querySelector(`[data-section-stop="${CSS.escape(id)}"]`);
}

/** Go to a section's heading. */
export function landOnSection(id: string): void {
  const heading = headingFor(id);
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: "nearest" });
}

/** Take the focus from a section's heading, once a task has the keys. */
export function leaveSection(): void {
  if (
    focusedSection() !== null &&
    document.activeElement instanceof HTMLElement
  ) {
    document.activeElement.blur();
  }
}

/** What the keys do with a section whose heading has the focus. */
export interface SectionKeys {
  readonly fold: (id: string) => void;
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
    fold: (id) => {
      controller.run(toggleFold(controller.context(), "section", id), null);
    },
    rename: (id) => {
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
      landOnSection(id);
    },
    remove: (id) => {
      const name = changeable(id);
      if (name === null) {
        return;
      }
      const commands = trash(controller.context(), "section", id);
      goOn(id);
      controller.run(commands, `Deleted ${name}`);
    },
  };
}
