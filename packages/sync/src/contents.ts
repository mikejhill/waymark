/** @file What an entity holds, which goes to the trash and back with it. */

import { Changes } from "./changes.ts";
import {
  type Change,
  type Entities,
  type EntityKind,
  type EntityMap,
  type WorkspaceState,
} from "./state.ts";

/** Finds what goes to the trash and back with an entity. */
export class Contents {
  /** Kinds that mean nothing without what they belong to, so they are no reason to keep it. */
  static readonly #attachedKinds: ReadonlySet<EntityKind> = new Set([
    "comment",
    "member",
    "notification",
  ]);

  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Ids of a task's descendants. */
  descendants(taskId: string): string[] {
    const ids: string[] = [];
    const queue = [taskId];
    for (
      let current = queue.shift();
      current !== undefined;
      current = queue.shift()
    ) {
      for (const task of this.#state.task.values()) {
        if (task.parentId === current) {
          ids.push(task.id);
          queue.push(task.id);
        }
      }
    }
    return ids;
  }

  /** Every entity a delete, restore, or purge of `kind`/`id` also affects, the entity itself first. */
  dependents(kind: EntityKind, id: string): Change[] {
    const refs = [
      ...this.#those(kind, (entity) => entity.id === id),
      ...this.#of(kind, id).filter(
        (change) => change.kind !== kind || change.id !== id,
      ),
    ];
    return [...refs, ...this.#attachedTo(refs)];
  }

  /**
   * Whether something holds anything that is not in the trash, so that removing it would lose
   * that. What `except` names does not count.
   */
  holdsLive(
    kind: EntityKind,
    id: string,
    except: ReadonlySet<string> = new Set(),
  ): boolean {
    return this.dependents(kind, id).some(
      (held) =>
        !Contents.#attachedKinds.has(held.kind) &&
        !except.has(`${held.kind}:${held.id}`) &&
        held.entity?.deletedAt === null,
    );
  }

  /** Ids of a project's sub-projects, at any depth. */
  #subProjects(projectId: string): string[] {
    const ids: string[] = [];
    const queue = [projectId];
    for (
      let current = queue.shift();
      current !== undefined;
      current = queue.shift()
    ) {
      for (const project of this.#state.project.values()) {
        if (project.parentId === current) {
          ids.push(project.id);
          queue.push(project.id);
        }
      }
    }
    return ids;
  }

  /** Every entity of a kind that passes a test, as changes that keep it as it is. */
  #those<K extends EntityKind>(
    kind: K,
    test: (entity: EntityMap[K]) => boolean,
  ): Change[] {
    const entities: Entities = this.#state;
    const map: ReadonlyMap<string, EntityMap[K]> = entities[kind];
    return [...map.values()]
      .filter(test)
      .map((entity) => Changes.of(kind, entity.id, entity));
  }

  /** Projects with their sections and tasks. */
  #withContents(projectIds: readonly string[]): Change[] {
    const ids = new Set(projectIds);
    return [
      ...this.#those("project", ({ id }) => ids.has(id)),
      ...this.#those("section", ({ projectId }) => ids.has(projectId)),
      ...this.#those("task", ({ projectId }) => ids.has(projectId)),
    ];
  }

  /** Everything in a team. */
  #teamContents(teamId: string): Change[] {
    const inTeam = (entity: {
      readonly teamId?: string | null | undefined;
    }): boolean => entity.teamId === teamId;
    return [
      ...this.#those("folder", inTeam),
      ...this.#those("label", inTeam),
      ...this.#those("view", inTeam),
      ...this.#those("template", inTeam),
      ...this.#withContents(
        [...this.#state.project.values()].filter(inTeam).map(({ id }) => id),
      ),
    ];
  }

  /** What an entity holds, which goes to the trash and back with it. */
  #of(kind: EntityKind, id: string): Change[] {
    if (kind === "team") {
      return this.#teamContents(id);
    }
    if (kind === "project") {
      return this.#withContents([id, ...this.#subProjects(id)]);
    }
    if (kind === "section") {
      return this.#those("task", ({ sectionId }) => sectionId === id);
    }
    const ids = new Set(kind === "task" ? this.descendants(id) : []);
    return this.#those("task", (task) => ids.has(task.id));
  }

  /** Comments and notifications of the tasks, projects, and team among `refs`, which go with them to the trash and back. */
  #attachedTo(refs: readonly Change[]): Change[] {
    const owners = new Set(
      refs
        .filter(({ kind }) => ["task", "project", "team"].includes(kind))
        .map((ref) => ref.id),
    );
    if (owners.size === 0) {
      return [];
    }
    const comments = [...this.#state.comment.values()]
      .filter((comment) =>
        owners.has(comment.taskId ?? comment.projectId ?? ""),
      )
      .map((comment) => Changes.of("comment", comment.id, comment));
    const notifications = [...this.#state.notification.values()]
      .filter(({ taskId, projectId, teamId }) =>
        owners.has(taskId ?? projectId ?? teamId ?? ""),
      )
      .map((notification) =>
        Changes.of("notification", notification.id, notification),
      );
    return [...comments, ...notifications];
  }
}
