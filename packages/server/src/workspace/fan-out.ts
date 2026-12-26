/** @file What one member's change to a shared project or team means for another member's copy of it. */

import { OrderKeys } from "@waymark/core";
import {
  Access,
  AccessCheck,
  type Change,
  type EntityKind,
  type WorkspaceState,
} from "@waymark/sync";

/** Finds who a change is for. */
export class Recipients {
  readonly #before: WorkspaceState;
  readonly #after: WorkspaceState;

  constructor(before: WorkspaceState, after: WorkspaceState) {
    this.#before = before;
    this.#after = after;
  }

  /** The changes plus everything that came along when a task or project moved to another space. */
  withMoved(changes: readonly Change[]): { kind: EntityKind; id: string }[] {
    const moved = this.#movedAmong(changes);
    const known = new Set(changes.map(({ kind, id }) => `${kind}:${id}`));
    const came = (kind: "section" | "task" | "comment"): string[] =>
      moved.size === 0
        ? []
        : [...this.#after[kind].keys()].filter(
            (id) =>
              !known.has(`${kind}:${id}`) &&
              (moved.has(new Access(this.#after).projectOf(kind, id) ?? "") ||
                (kind === "comment" &&
                  moved.has(this.#after.comment.get(id)?.taskId ?? ""))),
          );
    return [
      ...changes.map(({ kind, id }) => ({ kind, id })),
      ...(["section", "task", "comment"] as const).flatMap((kind) =>
        came(kind).map((id) => ({ kind, id })),
      ),
    ];
  }

  /** The other members of every shared project and team the changes touch. */
  of(changes: readonly Change[], actorId: string): Set<string> {
    const spaces = new Set(
      changes.flatMap(({ kind, id }) => [
        new Access(this.#before).spaceOf(kind, id),
        new Access(this.#after).spaceOf(kind, id),
      ]),
    );
    const users = [...spaces].flatMap((space) =>
      space === null
        ? []
        : new Access(this.#before)
            .membersOfSpace(space)
            .map(({ userId }) => userId),
    );
    return new Set(users.filter((userId) => userId !== actorId));
  }

  /** The tasks and projects among the changes that moved to another space. */
  #movedAmong(changes: readonly Change[]): Set<string> {
    return new Set(
      changes
        .filter(
          ({ kind, id }) =>
            (kind === "task" || kind === "project") &&
            new Access(this.#before).spaceOf(kind, id) !==
              new Access(this.#after).spaceOf(kind, id),
        )
        .map(({ id }) => id),
    );
  }
}

/** Keeps the copies of what others share up to date in someone's own workspace. */
export class SharedCopies {
  /** The kinds a shared space holds, parents before children. */
  static readonly #sharedKinds = [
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

  readonly #own: WorkspaceState;

  constructor(own: WorkspaceState) {
    this.#own = own;
  }

  /**
   * The changes that bring one member's copy in line with another's after a command.
   * An entity that left every space the two share is removed from the copy.
   */
  changesFor(
    userId: string,
    before: WorkspaceState,
    after: WorkspaceState,
    changes: readonly Change[],
  ): Change[] {
    const shares = (space: string | null): boolean =>
      space !== null &&
      new Access(before)
        .membersOfSpace(space)
        .some((member) => member.userId === userId);
    const result = new Recipients(before, after)
      .withMoved(changes)
      .flatMap(({ kind, id }): Change[] => {
        if (
          this.#own[kind].has(id) &&
          !shares(new Access(this.#own).spaceOf(kind, id))
        ) {
          // The member keeps something of their own under this id; leave it alone.
          return [];
        }
        const copy = shares(new Access(after).spaceOf(kind, id))
          ? this.#copyFor(after, kind, id)
          : null;
        if (copy !== null) {
          return AccessCheck.sameExcept(
            this.#own[kind].get(id),
            copy.entity,
            [],
          )
            ? []
            : [copy];
        }
        // Only what came from a shared space is removed, never the member's own.
        return shares(new Access(before).spaceOf(kind, id)) &&
          this.#own[kind].has(id)
          ? [{ kind, id, entity: null }]
          : [];
      });
    const members = changes.filter(
      ({ kind, id }) => kind === "member" && this.#own.member.has(id),
    );
    return [
      ...result,
      ...members,
      ...result.flatMap((change) => this.#aftermath(change)),
    ];
  }

  /** Everything in a project or team, as changes that put it in a new member's workspace. */
  attach(source: WorkspaceState, space: string): Change[] {
    return SharedCopies.#sharedKinds.flatMap((kind) =>
      [...source[kind].keys()]
        .filter((id) => new Access(source).spaceOf(kind, id) === space)
        .flatMap((id) => this.#copyFor(source, kind, id) ?? []),
    );
  }

  /** Changes that remove a project or team, and everything in it, from a member's workspace. */
  detach(space: string): Change[] {
    const removed = [...SharedCopies.#sharedKinds]
      .reverse()
      .flatMap((kind) =>
        [...this.#own[kind].keys()]
          .filter((id) => new Access(this.#own).spaceOf(kind, id) === space)
          .map((id): Change => ({ kind, id, entity: null })),
      );
    return [
      ...removed,
      ...new Access(this.#own).membersOfSpace(space).map(({ id }): Change => ({
        kind: "member",
        id,
        entity: null,
      })),
      ...removed.flatMap((change) => this.#aftermath(change)),
    ];
  }

  /** An order key after every team or project a user has. */
  #lastOrder(kind: "team" | "project"): string {
    const orders = [...this.#own[kind].values()]
      .map(({ order }) => order)
      .sort();
    return OrderKeys.between(orders.at(-1) ?? null, null);
  }

  /** What a member's own field starts as when something new reaches them. */
  #startOf(kind: EntityKind, field: string): unknown {
    if (field === "order") {
      return this.#lastOrder(kind === "team" ? "team" : "project");
    }
    return field === "parentId" ? null : false;
  }

  /** An entity of a shared space as one member's copy holds it; null when there is nothing to copy. */
  #copyFor(
    source: WorkspaceState,
    kind: EntityKind,
    id: string,
  ): Change | null {
    const entity = source[kind].get(id);
    if (entity === undefined) {
      return null;
    }
    const mine = new Map<string, unknown>(
      Object.entries(this.#own[kind].get(id) ?? {}),
    );
    const personal = new Map(
      Access.personalFields(kind, entity).map((field) => [
        field,
        mine.has(field) ? mine.get(field) : this.#startOf(kind, field),
      ]),
    );
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a copy has the fields of its original
    return {
      kind,
      id,
      entity: { ...entity, ...Object.fromEntries<unknown>(personal) },
    } as Change;
  }

  /** A member's own notifications about a task, project, or team that left their copy. */
  #notificationsOf(ownerId: string): Change[] {
    return [...this.#own.notification.values()]
      .filter(
        ({ taskId, projectId, teamId }) =>
          (taskId ?? projectId ?? teamId) === ownerId,
      )
      .map(({ id }) => ({ kind: "notification", id, entity: null }));
  }

  /** A member's own projects inside one that left their copy, moved to the top level. */
  #liftedFrom(projectId: string): Change[] {
    return [...this.#own.project.values()]
      .filter((project) => project.parentId === projectId)
      .map((project) => ({
        kind: "project",
        id: project.id,
        entity: { ...project, parentId: null },
      }));
  }

  /** What else changes in a member's copy when an entity is removed or trashed there. */
  #aftermath(change: Change): Change[] {
    if (change.entity?.deletedAt === null) {
      return [];
    }
    if (change.kind === "task" || change.kind === "team") {
      return this.#notificationsOf(change.id);
    }
    return change.kind === "project"
      ? [...this.#notificationsOf(change.id), ...this.#liftedFrom(change.id)]
      : [];
  }
}
