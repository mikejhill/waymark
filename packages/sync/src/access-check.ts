/** @file Whether a user may make changes in what others share. */

import type { Comment, Role } from "@waymark/core";

import { RANK, Access } from "./access.ts";
import { CommandError } from "./errors.ts";
import type { Change, Entity, WorkspaceState } from "./state.ts";

/** Checks that a user may make changes in what others share. */
export class AccessCheck {
  /** Why a change was refused. */
  static readonly #refusals: Readonly<Record<Role, string>> = {
    viewer: "You can view what is shared here, but not change it",
    commenter: "You can comment on what is shared here, but not change it",
    editor: "Only the owner can do that",
    owner: "People can change only their own comments",
  };

  readonly #before: WorkspaceState;
  readonly #userId: string;

  constructor(before: WorkspaceState, userId: string) {
    this.#before = before;
    this.#userId = userId;
  }

  /** True when two versions of an entity differ only in the named fields, or in when they changed. */
  static sameExcept(
    a: Entity | undefined,
    b: Entity | null,
    fields: readonly string[],
  ): boolean {
    if (a === undefined || b === null) {
      return false;
    }
    const ignored = new Set([...fields, "updatedAt"]);
    const right = new Map<string, unknown>(Object.entries(b));
    const left = new Map<string, unknown>(Object.entries(a));
    return [...new Set([...left.keys(), ...right.keys()])].every(
      (key) =>
        ignored.has(key) ||
        JSON.stringify(left.get(key)) === JSON.stringify(right.get(key)),
    );
  }

  /**
   * Check that a user may make these changes in every shared project and team they touch.
   * Something that moves is checked against the space it leaves and the one it enters.
   * @throws CommandError when a role does not allow one of them.
   */
  check(after: WorkspaceState, changes: readonly Change[]): void {
    if (this.#before.member.size === 0) {
      return;
    }
    const touched = new Set(
      changes
        .filter(({ kind }) => kind === "task" || kind === "project")
        .map(({ id }) => id),
    );
    for (const change of changes) {
      const { kind, id } = change;
      const from = new Access(this.#before).spaceOf(kind, id);
      for (const space of new Set([
        from,
        new Access(after).spaceOf(kind, id),
      ])) {
        const role =
          space === null
            ? null
            : Access.roleAmong(
                new Access(this.#before).membersOfSpace(space),
                this.#userId,
              );
        const entity = space === from ? this.#before[kind].get(id) : undefined;
        if (role !== null && !this.#mayChange(role, change, entity, touched)) {
          throw new CommandError("forbidden", AccessCheck.#refusals[role]);
        }
      }
    }
  }

  /** Fields an editor may change where the others need the owner. */
  static #editorFields(change: Change, before: Entity): readonly string[] {
    const own = Access.personalFields(change.kind, before);
    if (change.kind === "team") {
      return [...own, "name", "color"];
    }
    const details = [...own, "name", "description", "color"];
    // Only a project outside a team has a personal place; in a team, editors arrange the shelf.
    return own.includes("parentId")
      ? details
      : [...details, "order", "folderId", "archivedAt", "deletedAt"];
  }

  /** Whether a change needs the owner: ending a team or shared project, or taking a project out of its team. */
  static #needsOwner(before: Entity | undefined, change: Change): boolean {
    return (
      before !== undefined &&
      (change.kind === "project" || change.kind === "team") &&
      !AccessCheck.sameExcept(
        before,
        change.entity,
        AccessCheck.#editorFields(change, before),
      )
    );
  }

  /** Whether a comment may change: people change their own, and one goes to the trash with its task. */
  #mayChangeComment(
    role: Role,
    before: Comment | undefined,
    change: Change,
    withOwner: boolean,
  ): boolean {
    if (RANK[role] < RANK.commenter) {
      return false;
    }
    if (AccessCheck.sameExcept(before, change.entity, ["reactions"])) {
      return true;
    }
    // A comment without an author was written before the project was shared, by its owner.
    const own =
      before === undefined ||
      (before.authorId === undefined
        ? role === "owner"
        : before.authorId === this.#userId);
    if (own) {
      return true;
    }
    const onlyTrashed =
      change.entity === null ||
      AccessCheck.sameExcept(before, change.entity, ["deletedAt"]);
    return (
      onlyTrashed &&
      (role === "owner" || (withOwner && RANK[role] >= RANK.editor))
    );
  }

  /** Whether a role may make one change; `entity` is what it changes in the space, if it was there. */
  #mayChange(
    role: Role,
    change: Change,
    entity: Entity | undefined,
    touched: ReadonlySet<string>,
  ): boolean {
    if (change.kind === "comment") {
      const comment = this.#before.comment.get(change.id);
      const owner = comment?.taskId ?? comment?.projectId ?? "";
      return this.#mayChangeComment(role, comment, change, touched.has(owner));
    }
    const own = Access.personalFields(change.kind, entity);
    if (AccessCheck.sameExcept(entity, change.entity, own)) {
      return true;
    }
    return (
      RANK[role] >=
      RANK[AccessCheck.#needsOwner(entity, change) ? "owner" : "editor"]
    );
  }
}
