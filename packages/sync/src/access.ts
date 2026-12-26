/** @file Who may change what in a shared project. The same rules run on the server and in clients. */

import { Comparison } from "@waymark/core";
import type { Member, Role } from "@waymark/core";

import type { Entity, EntityKind, WorkspaceState } from "./state.ts";

/** Roles from the least to the most able. */
export const RANK: Readonly<Record<Role, number>> = {
  viewer: 0,
  commenter: 1,
  editor: 2,
  owner: 3,
};

/** Tells who shares what, and what each of them is there. */
export class Access {
  /** Fields each member keeps for themselves, whatever the others do. */
  static readonly #personalFields: Readonly<
    Partial<Record<EntityKind, readonly string[]>>
  > = {
    team: ["order", "collapsed"],
    folder: ["collapsed"],
    project: ["parentId", "order", "favorite", "collapsed"],
    label: ["favorite"],
    view: ["favorite"],
    section: ["collapsed"],
    task: ["collapsed"],
  };

  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The fields of an entity each member keeps for themselves. In a team, everyone sees projects in the same order. */
  static personalFields(
    kind: EntityKind,
    entity: Entity | null | undefined,
  ): readonly string[] {
    const teamId =
      kind === "project" && entity !== null && entity !== undefined
        ? new Map<string, unknown>(Object.entries(entity)).get("teamId")
        : null;
    return (teamId ?? null) === null
      ? (Access.#personalFields[kind] ?? [])
      : ["favorite", "collapsed"];
  }

  /** A user's role among members, or null when there are none. */
  static roleAmong(members: readonly Member[], userId: string): Role | null {
    return members.length === 0
      ? null
      : (members.find((member) => member.userId === userId)?.role ?? "viewer");
  }

  /** Everyone a space is shared with, its owner first; empty when it is not shared. */
  membersOfSpace(space: string): Member[] {
    return [...this.#state.member.values()]
      .filter((member) => member.projectId === space)
      .sort((a, b) =>
        Comparison.first(
          RANK[b.role] - RANK[a.role],
          a.name.localeCompare(b.name),
        ),
      );
  }

  /** Everyone who has a project or team; for a project in a team, the team's members. */
  membersOf(id: string): Member[] {
    return this.membersOfSpace(this.#state.project.get(id)?.teamId ?? id);
  }

  /** A user's role in a project or team, or null when it is not shared. */
  roleOf(id: string, userId: string): Role | null {
    return Access.roleAmong(this.membersOf(id), userId);
  }

  /** The project an entity belongs to, or null for a personal entity or one that does not exist. */
  projectOf(kind: EntityKind, id: string): string | null {
    if (kind === "project") {
      return this.#state.project.has(id) ? id : null;
    }
    if (kind === "section" || kind === "task") {
      return this.#state[kind].get(id)?.projectId ?? null;
    }
    return kind === "comment" ? (this.#projectOfComment(id) ?? null) : null;
  }

  /**
   * What an entity is shared as part of: its team, or else its project. Null for a personal
   * entity or one that does not exist.
   */
  spaceOf(kind: EntityKind, id: string): string | null {
    if (kind === "team") {
      return this.#state.team.has(id) ? id : null;
    }
    const projectId = this.projectOf(kind, id);
    return projectId === null
      ? this.#teamOf(kind, id)
      : (this.#state.project.get(projectId)?.teamId ?? projectId);
  }

  /** The project a comment belongs to, directly or through its task. */
  #projectOfComment(id: string): string | null | undefined {
    const comment = this.#state.comment.get(id);
    return (
      comment?.projectId ??
      this.#state.task.get(comment?.taskId ?? "")?.projectId
    );
  }

  /** The team a folder, label, view, or template is in; null for other kinds and personal ones. */
  #teamOf(kind: EntityKind, id: string): string | null {
    return kind === "folder" ||
      kind === "label" ||
      kind === "view" ||
      kind === "template"
      ? (this.#state[kind].get(id)?.teamId ?? null)
      : null;
  }
}
