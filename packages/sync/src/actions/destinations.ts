/** @file Where tasks go in a workspace. */

import { OrderKeys, type Section, type Task } from "@waymark/core";

import type { WorkspaceState } from "../state.ts";
import { WorkspaceStates } from "../state.ts";
import { Lookup } from "./entities.ts";

/** Finds where tasks go in a workspace. */
export class Destinations {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Find a live section of a project by name, ignoring case; of several, the one at hand. */
  sectionNamed(
    projectId: string,
    name: string,
    atHand: string | null,
  ): Section | undefined {
    const lower = name.toLowerCase();
    const named = Lookup.live(this.#state.section).filter(
      (section) =>
        section.projectId === projectId && section.name.toLowerCase() === lower,
    );
    return named.find((section) => section.id === atHand) ?? named[0];
  }

  /**
   * The project a line names, else the view's project, else the Inbox.
   * @param name - The name in the line, or null when it names none.
   * @param fallback - The view's project.
   * @param atHand - The one meant when several have the name; the view's project unless given.
   */
  projectIdFor(
    name: string | null,
    fallback: string | null,
    atHand: string | null = fallback,
  ): string {
    const named =
      name === null
        ? undefined
        : new Lookup(this.#state).projectNamed(name, atHand);
    return (
      named?.id ?? fallback ?? WorkspaceStates.inboxOf(this.#state)?.id ?? ""
    );
  }

  /** All descendants of a task. */
  descendantsOf(taskId: string): Task[] {
    const children = [...this.#state.task.values()].filter(
      (task) => task.parentId === taskId,
    );
    return children.flatMap((child) => [
      child,
      ...this.descendantsOf(child.id),
    ]);
  }

  /** The key between a task and its next sibling, so a copy lands right below it. */
  keyAfter(task: Task): string {
    const next = [...this.#state.task.values()]
      .filter(
        (other) =>
          other.deletedAt === null &&
          other.projectId === task.projectId &&
          other.sectionId === task.sectionId &&
          other.parentId === task.parentId &&
          OrderKeys.compare(other.order, task.order) > 0,
      )
      .sort((a, b) => OrderKeys.compare(a.order, b.order))[0];
    return OrderKeys.between(task.order, next?.order ?? null);
  }
}
