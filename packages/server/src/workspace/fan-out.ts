/** @file What one member's change to a shared project or team means for another member's copy of it. */

import { OrderKeys } from "@waymark/core";
import {
  Access,
  AccessCheck,
  type Change,
  type EntityKind,
  type WorkspaceState,
} from "@waymark/sync";

/** An order key after every team or project a user has. */
function lastOrder(own: WorkspaceState, kind: "team" | "project"): string {
  const orders = [...own[kind].values()].map(({ order }) => order).sort();
  return OrderKeys.between(orders.at(-1) ?? null, null);
}

/** What a member's own field starts as when something new reaches them. */
function startOf(
  own: WorkspaceState,
  kind: EntityKind,
  field: string,
): unknown {
  if (field === "order") {
    return lastOrder(own, kind === "team" ? "team" : "project");
  }
  return field === "parentId" ? null : false;
}

/** An entity of a shared space as one member's copy holds it; null when there is nothing to copy. */
function copyFor(
  own: WorkspaceState,
  source: WorkspaceState,
  kind: EntityKind,
  id: string,
): Change | null {
  const entity = source[kind].get(id);
  if (entity === undefined) {
    return null;
  }
  const mine = new Map<string, unknown>(
    Object.entries(own[kind].get(id) ?? {}),
  );
  const personal = new Map(
    Access.personalFields(kind, entity).map((field) => [
      field,
      mine.has(field) ? mine.get(field) : startOf(own, kind, field),
    ]),
  );
  return {
    kind,
    id,
    entity: { ...entity, ...Object.fromEntries<unknown>(personal) },
  } as Change;
}

/** A member's own notifications about a task, project, or team that left their copy. */
function notificationsOf(own: WorkspaceState, ownerId: string): Change[] {
  return [...own.notification.values()]
    .filter(
      ({ taskId, projectId, teamId }) =>
        (taskId ?? projectId ?? teamId) === ownerId,
    )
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
  if (change.kind === "task" || change.kind === "team") {
    return notificationsOf(own, change.id);
  }
  return change.kind === "project"
    ? [...notificationsOf(own, change.id), ...liftedFrom(own, change.id)]
    : [];
}

/** The tasks and projects among the changes that moved to another space. */
function movedAmong(
  before: WorkspaceState,
  after: WorkspaceState,
  changes: readonly Change[],
): Set<string> {
  return new Set(
    changes
      .filter(
        ({ kind, id }) =>
          (kind === "task" || kind === "project") &&
          new Access(before).spaceOf(kind, id) !==
            new Access(after).spaceOf(kind, id),
      )
      .map(({ id }) => id),
  );
}

/** The changes plus everything that came along when a task or project moved to another space. */
function withMoved(
  before: WorkspaceState,
  after: WorkspaceState,
  changes: readonly Change[],
): { kind: EntityKind; id: string }[] {
  const moved = movedAmong(before, after, changes);
  const known = new Set(changes.map(({ kind, id }) => `${kind}:${id}`));
  const came = (kind: "section" | "task" | "comment"): string[] =>
    moved.size === 0
      ? []
      : [...after[kind].keys()].filter(
          (id) =>
            !known.has(`${kind}:${id}`) &&
            (moved.has(new Access(after).projectOf(kind, id) ?? "") ||
              (kind === "comment" &&
                moved.has(after.comment.get(id)?.taskId ?? ""))),
        );
  return [
    ...changes.map(({ kind, id }) => ({ kind, id })),
    ...(["section", "task", "comment"] as const).flatMap((kind) =>
      came(kind).map((id) => ({ kind, id })),
    ),
  ];
}

/** The other members of every shared project and team the changes touch. */
export function recipients(
  before: WorkspaceState,
  after: WorkspaceState,
  changes: readonly Change[],
  actorId: string,
): Set<string> {
  const spaces = new Set(
    changes.flatMap(({ kind, id }) => [
      new Access(before).spaceOf(kind, id),
      new Access(after).spaceOf(kind, id),
    ]),
  );
  const users = [...spaces].flatMap((space) =>
    space === null
      ? []
      : new Access(before).membersOfSpace(space).map(({ userId }) => userId),
  );
  return new Set(users.filter((userId) => userId !== actorId));
}

/**
 * The changes that bring one member's copy in line with another's after a command.
 * An entity that left every space the two share is removed from the copy.
 */
export function changesFor(
  userId: string,
  own: WorkspaceState,
  before: WorkspaceState,
  after: WorkspaceState,
  changes: readonly Change[],
): Change[] {
  const shares = (space: string | null): boolean =>
    space !== null &&
    new Access(before)
      .membersOfSpace(space)
      .some((member) => member.userId === userId);
  const result = withMoved(before, after, changes).flatMap(
    ({ kind, id }): Change[] => {
      if (own[kind].has(id) && !shares(new Access(own).spaceOf(kind, id))) {
        // The member keeps something of their own under this id; leave it alone.
        return [];
      }
      const copy = shares(new Access(after).spaceOf(kind, id))
        ? copyFor(own, after, kind, id)
        : null;
      if (copy !== null) {
        return AccessCheck.sameExcept(own[kind].get(id), copy.entity, [])
          ? []
          : [copy];
      }
      // Only what came from a shared space is removed, never the member's own.
      return shares(new Access(before).spaceOf(kind, id)) && own[kind].has(id)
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

/** The kinds a shared space holds, parents before children. */
const SHARED_KINDS = [
  "team",
  "folder",
  "label",
  "view",
  "template",
  "project",
  "section",
  "task",
  "comment",
] as const;

/** Everything in a project or team, as changes that put it in a new member's workspace. */
export function attach(
  own: WorkspaceState,
  source: WorkspaceState,
  space: string,
): Change[] {
  return SHARED_KINDS.flatMap((kind) =>
    [...source[kind].keys()]
      .filter((id) => new Access(source).spaceOf(kind, id) === space)
      .flatMap((id) => copyFor(own, source, kind, id) ?? []),
  );
}

/** Changes that remove a project or team, and everything in it, from a member's workspace. */
export function detach(own: WorkspaceState, space: string): Change[] {
  const removed = [...SHARED_KINDS]
    .reverse()
    .flatMap((kind) =>
      [...own[kind].keys()]
        .filter((id) => new Access(own).spaceOf(kind, id) === space)
        .map((id): Change => ({ kind, id, entity: null })),
    );
  return [
    ...removed,
    ...new Access(own).membersOfSpace(space).map(({ id }): Change => ({
      kind: "member",
      id,
      entity: null,
    })),
    ...removed.flatMap((change) => aftermath(own, change)),
  ];
}
