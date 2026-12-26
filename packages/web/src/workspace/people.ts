/** @file People in shared projects: who a task is for, and what the user may do. */

import type { Project, Task } from "@waymark/core";
import { Access, type WorkspaceState } from "@waymark/sync";

/** What people may do in a project. */
export class People {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Whether the user may change a project's tasks; true for a project that is not shared. */
  mayEdit(projectId: string | null): boolean {
    const role =
      projectId === null
        ? null
        : new Access(this.#state).roleOf(projectId, this.#state.userId);
    return role === null || role === "owner" || role === "editor";
  }

  /** Whether the user owns a project or team; true for one that is not shared. */
  isOwner(id: string): boolean {
    return (
      (new Access(this.#state).roleOf(id, this.#state.userId) ?? "owner") ===
      "owner"
    );
  }

  /** Whether the user may archive or delete a project. */
  mayEnd(project: Project): boolean {
    // A team's editors share the shelf; a project shared by itself is its owner's to end.
    return (
      !project.isInbox &&
      this.mayEdit(project.id) &&
      (this.isOwner(project.id) || (project.teamId ?? null) !== null)
    );
  }

  /** Whether the user may comment in a project. */
  mayComment(projectId: string): boolean {
    return (
      new Access(this.#state).roleOf(projectId, this.#state.userId) !== "viewer"
    );
  }

  /** The name of the person a task is for, or null when it is for anyone. */
  assigneeName(task: Task): string | null {
    const assigneeId = task.assigneeId ?? null;
    if (assigneeId === null) {
      return null;
    }
    return (
      new Access(this.#state)
        .membersOf(task.projectId)
        .find((member) => member.userId === assigneeId)?.name ?? null
    );
  }
}
