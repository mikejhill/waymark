/** @file What one member's change to a shared project means for another member's copy of it. */

import { keyBetween, type Project } from "@waymark/core";
import {
  membersOf,
  projectOf,
  sameExcept,
  type Change,
  type EntityKind,
  type WorkspaceState,
} from "@waymark/sync";

/** An order key after every project a user has. */
function lastOrder(state: WorkspaceState): string {
  const orders = [...state.project.values()].map(({ order }) => order).sort();
  return keyBetween(orders.at(-1) ?? null, null);
}

/** A shared project as one member sees it: their own place for it, and everything else shared. */
function projectFor(own: WorkspaceState, shared: Project): Project {
  const mine = own.project.get(shared.id);
  return {
    ...shared,
    parentId: mine?.parentId ?? null,
    order: mine?.order ?? lastOrder(own),
    favorite: mine?.favorite ?? false,
    collapsed: mine?.collapsed ?? false,
  };
}

/** An entity of a shared project as one member's copy holds it; null when there is nothing to copy. */
export function copyFor(
  own: WorkspaceState,
  source: WorkspaceState,
  kind: EntityKind,
  id: string,
): Change | null {
  if (kind === "project") {
    const entity = source.project.get(id);
    return entity === undefined
      ? null
      : { kind, id, entity: projectFor(own, entity) };
  }
  if (kind === "section" || kind === "task") {
    const entity = source[kind].get(id);
    const collapsed = own[kind].get(id)?.collapsed ?? false;
    return entity === undefined
      ? null
      : ({ kind, id, entity: { ...entity, collapsed } } as Change);
  }
  const comment = kind === "comment" ? source.comment.get(id) : undefined;
  return comment === undefined
    ? null
    : { kind: "comment", id, entity: comment };
}

/** A member's own notifications about a task or project that left their copy. */
function notificationsOf(own: WorkspaceState, ownerId: string): Change[] {
  return [...own.notification.values()]
    .filter(({ taskId, projectId }) => (taskId ?? projectId) === ownerId)
    .map(({ id }) => ({ kind: "notification", id, entity: null }));
}

/** A member's own projects inside one that left their copy, moved to the top level. */
function liftedFrom(own: WorkspaceState, projectId: string): Change[] {
  return [...own.project.values()]
    .filter((project) => project.parentId === projectId)
    .map((project) => ({
      kind: "project",
      id: project.id,
      entity: { ...project, parentId: null },
    }));
}

/** What else changes in a member's copy when an entity is removed or trashed there. */
function aftermath(own: WorkspaceState, change: Change): Change[] {
  if (change.entity?.deletedAt === null) {
    return [];
  }
  if (change.kind === "task") {
    return notificationsOf(own, change.id);
  }
  return change.kind === "project"
    ? [...notificationsOf(own, change.id), ...liftedFrom(own, change.id)]
    : [];
}

/** The changes plus the comments of every task that moved to another project. */
function withMovedComments(
  before: WorkspaceState,
  after: WorkspaceState,
  changes: readonly Change[],
): { kind: EntityKind; id: string }[] {
  const moved = new Set(
    changes
      .filter(
        ({ kind, id }) =>
          kind === "task" &&
          projectOf(before, kind, id) !== projectOf(after, kind, id),
      )
      .map(({ id }) => id),
  );
  const comments = [...after.comment.values()]
    .filter((comment) => moved.has(comment.taskId ?? ""))
    .map(({ id }) => ({ kind: "comment" as const, id }));
  return [...changes.map(({ kind, id }) => ({ kind, id })), ...comments];
}

/** The other members of every shared project the changes touch. */
export function recipients(
  before: WorkspaceState,
  after: WorkspaceState,
  changes: readonly Change[],
  actorId: string,
): Set<string> {
  const projects = new Set(
    changes.flatMap(({ kind, id }) => [
      projectOf(before, kind, id),
      projectOf(after, kind, id),
    ]),
  );
  const users = [...projects].flatMap((projectId) =>
    projectId === null
      ? []
      : membersOf(before, projectId).map(({ userId }) => userId),
  );
  return new Set(users.filter((userId) => userId !== actorId));
}

/**
 * The changes that bring one member's copy in line with another's after a command.
 * An entity that left every project the two share is removed from the copy.
 */
export function changesFor(
  userId: string,
  own: WorkspaceState,
  before: WorkspaceState,
  after: WorkspaceState,
  changes: readonly Change[],
): Change[] {
  const shares = (projectId: string | null): boolean =>
    projectId !== null &&
    membersOf(before, projectId).some((member) => member.userId === userId);
  const result = withMovedComments(before, after, changes).flatMap(
    ({ kind, id }): Change[] => {
      const held = projectOf(own, kind, id);
      if (held !== null && !shares(held)) {
        // The member keeps something of their own under this id; leave it alone.
        return [];
      }
      const copy = shares(projectOf(after, kind, id))
        ? copyFor(own, after, kind, id)
        : null;
      if (copy !== null) {
        return sameExcept(own[kind].get(id), copy.entity, []) ? [] : [copy];
      }
      // Only what came from a shared project is removed, never the member's own.
      return shares(projectOf(before, kind, id)) && own[kind].has(id)
        ? [{ kind, id, entity: null }]
        : [];
    },
  );
  const members = changes.filter(
    ({ kind, id }) => kind === "member" && own.member.has(id),
  );
  return [
    ...result,
    ...members,
    ...result.flatMap((change) => aftermath(own, change)),
  ];
}

/** Everything in a project, as changes that put it in a new member's workspace. */
export function attach(
  own: WorkspaceState,
  source: WorkspaceState,
  projectId: string,
): Change[] {
  const kinds = ["project", "section", "task", "comment"] as const;
  return kinds.flatMap((kind) =>
    [...source[kind].keys()]
      .filter((id) => projectOf(source, kind, id) === projectId)
      .flatMap((id) => copyFor(own, source, kind, id) ?? []),
  );
}

/** Changes that remove a project, and everything in it, from a member's workspace. */
export function detach(own: WorkspaceState, projectId: string): Change[] {
  const kinds = ["comment", "task", "section", "project"] as const;
  const removed = kinds.flatMap((kind) =>
    [...own[kind].keys()]
      .filter((id) => projectOf(own, kind, id) === projectId)
      .map((id): Change => ({ kind, id, entity: null })),
  );
  return [
    ...removed,
    ...membersOf(own, projectId).map(({ id }): Change => ({
      kind: "member",
      id,
      entity: null,
    })),
    ...removed.flatMap((change) => aftermath(own, change)),
  ];
}
