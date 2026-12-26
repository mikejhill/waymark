/** @file Puts right what a command leaves behind: sub-tasks elsewhere, and people who are not there. */

import { type Task } from "@waymark/core";

import { Access } from "./access.ts";
import { Changes } from "./changes.ts";
import { Contents } from "./contents.ts";
import type { Draft } from "./draft.ts";
import { type WorkspaceState } from "./state.ts";

/** Puts right what a command left behind in a draft. */
export class Settling {
  readonly #draft: Draft;

  constructor(draft: Draft) {
    this.#draft = draft;
  }

  /** Clear the assignee of each touched task whose project that person does not have. */
  settleAssignees(): void {
    for (const task of this.#touchedTasks()) {
      const known =
        (task.assigneeId ?? null) === null ||
        new Access(this.#draft.state)
          .membersOf(task.projectId)
          .some((member) => member.userId === task.assigneeId);
      if (!known) {
        this.#draft.set(
          Changes.of("task", task.id, { ...task, assigneeId: null }),
        );
      }
    }
  }

  /**
   * Take sub-tasks along when a task moves to another project or section. The device that moves
   * it may not know all of them.
   */
  settleSubtasks(before: WorkspaceState): void {
    const ids = this.#draft.changes
      .filter(({ kind }) => kind === "task")
      .map((change) => change.id)
      .filter((id) =>
        Settling.#hasMoved(before.task.get(id), this.#draft.state.task.get(id)),
      );
    for (const id of ids) {
      const { projectId, sectionId } = this.#draft.require("task", id);
      for (const childId of new Contents(this.#draft.state).descendants(id)) {
        const child = this.#draft.require("task", childId);
        if (child.projectId !== projectId || child.sectionId !== sectionId) {
          this.#draft.set(
            Changes.of("task", childId, { ...child, projectId, sectionId }),
          );
        }
      }
    }
  }

  /** The tasks a draft touched: changed ones, and those in changed projects, which may have new members. */
  #touchedTasks(): Task[] {
    const ids = new Set(
      this.#draft.changes
        .filter(({ kind }) => kind === "task" || kind === "project")
        .map(({ id }) => id),
    );
    return ids.size === 0
      ? []
      : [...this.#draft.state.task.values()].filter(
          (task) => ids.has(task.id) || ids.has(task.projectId),
        );
  }

  /** Whether a task that was there before is in another project or section now. */
  static #hasMoved(was: Task | undefined, now: Task | undefined): boolean {
    return (
      was !== undefined &&
      now !== undefined &&
      (was.projectId !== now.projectId || was.sectionId !== now.sectionId)
    );
  }
}
