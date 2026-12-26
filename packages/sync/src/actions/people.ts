/** @file Find the person a task line names. */

import { Access } from "../access.ts";
import type { WorkspaceState } from "../state.ts";

/** Finds people to give tasks to. */
export class Assignees {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The member of a project a line names, with `me` for the user, or null. */
  find(projectId: string, name: string | null): string | null {
    const lower = name?.toLowerCase();
    const members = new Access(this.#state).membersOf(projectId);
    const found =
      members.find((member) => member.name.toLowerCase() === lower) ??
      members.find(
        (member) => lower === "me" && member.userId === this.#state.userId,
      );
    return found?.userId ?? null;
  }
}
