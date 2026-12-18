/** @file Who a shared project's tasks are for: finding people by id and by name. */

import type { Task } from "@waymark/core";
import { membersOf, type WorkspaceState } from "@waymark/sync";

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
