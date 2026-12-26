/** @file What can be shared, as what, and how that is told. */

import type { Project, Role } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { HttpError } from "../shared/errors.ts";
import type { ActivityDraft, News } from "../workspace/index.ts";

/** Checks what someone asks to share, and words it for the others. */
export class SharingRules {
  /** Roles that can be given; a project has one owner. */
  static readonly #given: ReadonlySet<string> = new Set([
    "editor",
    "commenter",
    "viewer",
  ]);

  /** Whether a role is one that can be given. */
  static #canBeGiven(role: string): role is Role {
    return SharingRules.#given.has(role);
  }

  /** Read a role that can be given. */
  static givenRole(role: string): Role {
    if (!SharingRules.#canBeGiven(role)) {
      throw new HttpError(
        400,
        "badRequest",
        "Choose editor, commenter, or viewer",
      );
    }
    return role;
  }

  /** What a notification says was shared. */
  static named(
    state: WorkspaceState,
    id: string,
  ): Omit<News, "event" | "taskId" | "text"> {
    const team = state.team.get(id);
    return team === undefined
      ? { projectId: id, title: state.project.get(id)?.name ?? "" }
      : { projectId: null, teamId: id, title: team.name };
  }

  /** A history entry for someone joining or leaving; no name when they did it themselves. */
  static membership(
    event: "joined" | "left",
    state: WorkspaceState,
    projectId: string,
    person: { readonly id: string; readonly name: string },
  ): ActivityDraft {
    return {
      event,
      kind: "member",
      entityId: person.id,
      projectId,
      taskId: null,
      title: SharingRules.named(state, projectId).title,
      detail: person.name,
    };
  }

  /** Refuse projects that cannot have members of their own. */
  static checkShareable(project: Project | undefined): void {
    if (project?.isInbox === true) {
      throw new HttpError(400, "badRequest", "The Inbox cannot be shared");
    }
    if ((project?.teamId ?? null) !== null) {
      throw new HttpError(
        400,
        "badRequest",
        "Everyone in the team has this project; add people to the team instead",
      );
    }
  }
}
