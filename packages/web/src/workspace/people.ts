/** @file People in shared projects: who a task is for, and what the user may do. */

import type { Project, Task } from "@waymark/core";
import { Access, type WorkspaceState } from "@waymark/sync";

/** Whether the user may change a project's tasks; true for a project that is not shared. */
export function mayEdit(
  state: WorkspaceState,
  projectId: string | null,
): boolean {
  const role =
    projectId === null
      ? null
      : new Access(state).roleOf(projectId, state.userId);
  return role === null || role === "owner" || role === "editor";
}

/** Whether the user owns a project or team; true for one that is not shared. */
export function isOwner(state: WorkspaceState, id: string): boolean {
  return (new Access(state).roleOf(id, state.userId) ?? "owner") === "owner";
}

/** Whether the user may archive or delete a project. */
export function mayEnd(state: WorkspaceState, project: Project): boolean {
  // A team's editors share the shelf; a project shared by itself is its owner's to end.
  return (
    !project.isInbox &&
    mayEdit(state, project.id) &&
    (isOwner(state, project.id) || (project.teamId ?? null) !== null)
  );
}

/** Whether the user may comment in a project. */
export function mayComment(state: WorkspaceState, projectId: string): boolean {
  return new Access(state).roleOf(projectId, state.userId) !== "viewer";
}

/** The name of the person a task is for, or null when it is for anyone. */
export function assigneeName(state: WorkspaceState, task: Task): string | null {
  const assigneeId = task.assigneeId ?? null;
  if (assigneeId === null) {
    return null;
  }
  return (
    new Access(state)
      .membersOf(task.projectId)
      .find((member) => member.userId === assigneeId)?.name ?? null
  );
}
