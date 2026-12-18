/** @file Find the person a task line names. */

import { membersOf } from "../access.js";
import type { WorkspaceState } from "../state.js";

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
