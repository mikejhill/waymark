/** @file What a menu at the pointer is for. */

import type { Project } from "@waymark/core";
import { WorkspaceStates, type WorkspaceState } from "@waymark/sync";

import { Routes, type ViewRef } from "../workspace/index.ts";
import { MoreChoices, type MoreProps } from "./more-choices.ts";

/** What a menu is for. */
export type Target =
  | { readonly kind: "task"; readonly id: string }
  | { readonly kind: "section"; readonly id: string }
  | {
      readonly kind: "place";
      readonly viewRef: ViewRef;
      readonly labelId: string | undefined;
    };

/** A menu that is open, and where. */
export interface Opened {
  readonly target: Target;
  readonly x: number;
  readonly y: number;
  /** What had the focus before, to have it again after. */
  readonly opener?: Element | null | undefined;
}

/** What a menu at the pointer is for, and where it opens. */
export class MenuTargets {
  /** What is under the pointer that has a menu; null leaves the browser its own, as in a text field. */
  static targetAt(at: EventTarget | null): Target | null {
    if (
      !(at instanceof Element) ||
      at.closest("input, textarea, select, .menu-card, [contenteditable]") !==
        null
    ) {
      return null;
    }
    const task = at.closest<HTMLElement>("[data-task-id]")?.dataset["taskId"];
    if (task !== undefined) {
      return { kind: "task", id: task };
    }
    const section =
      at.closest<HTMLElement>("[data-section]")?.dataset["section"];
    return section === undefined
      ? MenuTargets.#placeAt(at)
      : { kind: "section", id: section };
  }

  /** Whether something is part of an open menu of this kind, and not a field in it. */
  static isOnMenu(at: EventTarget | null): boolean {
    return (
      at instanceof Element &&
      at.closest(".context-menu") !== null &&
      at.closest("input") === null
    );
  }

  /** Where a menu opens: at the pointer, or under what has the focus when a key asked for it. */
  static pointOf(event: MouseEvent): { x: number; y: number } {
    if (
      event.clientX !== 0 ||
      event.clientY !== 0 ||
      !(event.target instanceof Element)
    ) {
      return { x: event.clientX, y: event.clientY };
    }
    const box = event.target.getBoundingClientRect();
    return { x: box.left, y: box.bottom };
  }

  /** What a place's menu is about. */
  static moreOf(
    state: WorkspaceState,
    target: Extract<Target, { kind: "place" }>,
  ): MoreProps {
    const { viewRef, labelId } = target;
    return {
      state,
      viewRef,
      labelId,
      project: MenuTargets.#projectOf(state, viewRef),
    };
  }

  /** Whether there is anything to put in the menu. */
  static hasItems(state: WorkspaceState, { target }: Opened): boolean {
    switch (target.kind) {
      case "task":
        return state.task.has(target.id);
      case "section":
        return state.section.has(target.id);
      case "place":
        return MoreChoices.hasAny(MenuTargets.moreOf(state, target));
    }
  }

  /** The place a row in a list of places is for, also from its buttons. */
  static #placeAt(element: Element): Target | null {
    const link = element
      .closest(".place-row, .team-heading, .group-heading, .table-group")
      ?.querySelector(":scope > a, th > a");
    return link === null || link === undefined
      ? null
      : {
          kind: "place",
          viewRef: Routes.viewOf(link.getAttribute("href") ?? ""),
          labelId:
            link.closest<HTMLElement>("[data-label]")?.dataset["label"] ??
            undefined,
        };
  }

  /** The project a view lists, if it lists one. */
  static #projectOf(state: WorkspaceState, ref: ViewRef): Project | null {
    if (ref.kind === "project") {
      return state.project.get(ref.id) ?? null;
    }
    return ref.kind === "builtin" && ref.id === "inbox"
      ? (WorkspaceStates.inboxOf(state) ?? null)
      : null;
  }
}
