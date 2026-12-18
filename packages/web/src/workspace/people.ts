/** @file People in shared projects: who a task is for, and what the user may do. */

import type { Task } from "@waymark/core";
import { membersOf, roleOf, type WorkspaceState } from "@waymark/sync";

/** Whether the user may change a project's tasks; true for a project that is not shared. */
export function mayEdit(
  state: WorkspaceState,
  projectId: string | null,
): boolean {
  const role =
    projectId === null ? null : roleOf(state, projectId, state.userId);
  return role === null || role === "owner" || role === "editor";
}

/** Whether the user owns a project or team; true for one that is not shared. */
export function isOwner(state: WorkspaceState, id: string): boolean {
  return (roleOf(state, id, state.userId) ?? "owner") === "owner";
}

/** Whether the user may comment in a project. */
export function mayComment(state: WorkspaceState, projectId: string): boolean {
  return roleOf(state, projectId, state.userId) !== "viewer";
}

/** The name of the person a task is for, or null when it is for anyone. */
export function assigneeName(state: WorkspaceState, task: Task): string | null {
  const assigneeId = task.assigneeId ?? null;
  if (assigneeId === null) {
    return null;
  }
  return (
    membersOf(state, task.projectId).find(
      (member) => member.userId === assigneeId,
    )?.name ?? null
  );
}

/** The member of a project a line names, with `me` for the user, or null. */
export function assigneeIn(
  state: WorkspaceState,
  projectId: string,
  name: string | null,
): string | null {
  const lower = name?.toLowerCase();
  const members = membersOf(state, projectId);
  const found =
    members.find((member) => member.name.toLowerCase() === lower) ??
    members.find((member) => lower === "me" && member.userId === state.userId);
  return found?.userId ?? null;
}
