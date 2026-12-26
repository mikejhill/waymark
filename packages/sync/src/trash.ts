/** @file Puts things in the trash, takes them out, and removes them for good. */

import { Changes } from "./changes.ts";
import { Contents } from "./contents.ts";
import type { Draft } from "./draft.ts";
import { CommandError } from "./errors.ts";
import { type EntityKind } from "./state.ts";

/** Moves things of a draft to the trash and back. */
export class Trash {
  readonly #draft: Draft;

  constructor(draft: Draft) {
    this.#draft = draft;
  }

  /** Apply `delete`: trash the entity and its dependents that are not already trashed. */
  delete(kind: EntityKind, id: string, at: string): void {
    if (kind === "project" && this.#draft.require("project", id).isInbox) {
      throw new CommandError("forbidden", "The Inbox cannot be deleted");
    }
    this.#draft.require(kind, id);
    for (const change of new Contents(this.#draft.state).dependents(kind, id)) {
      if (change.entity?.deletedAt === null) {
        this.#draft.set(Changes.withDeletedAt(change, at, at));
      }
    }
  }

  /** Apply `restore`: bring back the entity and the dependents trashed at the same moment. */
  restore(kind: EntityKind, id: string, at: string): void {
    const deletedAt = this.#draft.require(kind, id).deletedAt;
    if (deletedAt === null) {
      return;
    }
    const restored = new Contents(this.#draft.state)
      .dependents(kind, id)
      .filter((change) => change.entity?.deletedAt === deletedAt);
    for (const change of restored) {
      this.#draft.set(Changes.withDeletedAt(change, null, at));
    }
    for (const change of restored) {
      this.#rehome(change.kind, change.id, at);
    }
  }

  /** Apply `purge`: remove the entity and its dependents permanently. */
  purge(kind: EntityKind, id: string): void {
    if (kind === "project" && this.#draft.require("project", id).isInbox) {
      throw new CommandError("forbidden", "The Inbox cannot be deleted");
    }
    this.#draft.require(kind, id);
    const purged = new Contents(this.#draft.state).dependents(kind, id);
    const ids = new Set(purged.map((change) => change.id));
    for (const member of this.#draft.state.member.values()) {
      if (ids.has(member.projectId)) {
        this.#draft.set(Changes.of("member", member.id, null));
      }
    }
    for (const change of purged) {
      this.#draft.set(Changes.of(change.kind, change.id, null));
    }
    if (kind === "folder") {
      this.#emptyFolder(id);
    }
  }

  /** Whether something is in the trash; what does not exist is not. */
  static #isTrashed(
    entity: { readonly deletedAt: string | null } | undefined,
  ): boolean {
    return (entity?.deletedAt ?? null) !== null;
  }

  /** Take a restored task out of a parent or section that is still in the trash. */
  #rehomeTask(id: string): void {
    const task = this.#draft.require("task", id);
    const { state } = this.#draft;
    const parentId = Trash.#isTrashed(state.task.get(task.parentId ?? ""))
      ? null
      : task.parentId;
    const sectionId = Trash.#isTrashed(state.section.get(task.sectionId ?? ""))
      ? null
      : task.sectionId;
    if (parentId !== task.parentId || sectionId !== task.sectionId) {
      this.#draft.set(Changes.of("task", id, { ...task, parentId, sectionId }));
    }
  }

  /** Take a restored project out of a parent that is still in the trash. */
  #rehomeProject(id: string): void {
    const project = this.#draft.require("project", id);
    if (
      Trash.#isTrashed(this.#draft.state.project.get(project.parentId ?? ""))
    ) {
      this.#draft.set(
        Changes.of("project", id, { ...project, parentId: null }),
      );
    }
  }

  /** Find a place for something restored when what held it is still in the trash. */
  #rehome(kind: EntityKind, id: string, at: string): void {
    if (kind === "project") {
      this.#rehomeProject(id);
      return;
    }
    if (kind !== "task" && kind !== "section") {
      return;
    }
    // Its project comes back too, or what was restored would be nowhere to be seen.
    const { projectId } = this.#draft.require(kind, id);
    const project = this.#draft.require("project", projectId);
    if (Trash.#isTrashed(project)) {
      this.#draft.set(
        Changes.withDeletedAt(
          Changes.of("project", projectId, project),
          null,
          at,
        ),
      );
      this.#rehomeProject(projectId);
    }
    if (kind === "task") {
      this.#rehomeTask(id);
    }
  }

  /** Leave the projects of a folder that is gone in their team. */
  #emptyFolder(folderId: string): void {
    for (const project of this.#draft.state.project.values()) {
      if (project.folderId === folderId) {
        this.#draft.set(
          Changes.of("project", project.id, { ...project, folderId: null }),
        );
      }
    }
  }
}
