/** @file What a dragged section says of itself. */

import type { WorkspaceState } from "@waymark/sync";
import type { DragEvent } from "react";

import type { ViewRef } from "../workspace/index.ts";

/** What a dragged section says of itself, and where it lands. */
export class SectionDrags {
  /** The type of a dragged section. */
  static readonly type = "application/x-waymark-section";

  /** The type that says which project a dragged section is in, as its data cannot be read before the drop. */
  static typeIn(projectId: string): string {
    return `${SectionDrags.type}-in-${projectId.toLowerCase()}`;
  }

  /** Where a project is shown: the Inbox has a page of its own. */
  static projectRef(state: WorkspaceState, id: string): ViewRef {
    return state.project.get(id)?.isInbox === true
      ? { kind: "builtin", id: "inbox" }
      : { kind: "project", id };
  }

  /** The section something is over, by the element that shows it. */
  static groupAt(event: DragEvent): HTMLElement | null {
    return event.target instanceof Element
      ? event.target.closest<HTMLElement>("[data-section-group]")
      : null;
  }

  /** Whether the pointer is over the later half of a section: the lower, or on a board the right. */
  static isLater(
    event: DragEvent,
    group: HTMLElement,
    board: boolean,
  ): boolean {
    const box = group.getBoundingClientRect();
    return board
      ? event.clientX > box.left + box.width / 2
      : event.clientY > box.top + box.height / 2;
  }
}
