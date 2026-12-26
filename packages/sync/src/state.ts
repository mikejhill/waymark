/** @file The synchronized workspace state and the entity kinds it holds. */

import type {
  Comment,
  DisplaySettings,
  Folder,
  Label,
  Member,
  Notification,
  Project,
  SavedView,
  Section,
  Setting,
  Task,
  Team,
  Template,
} from "@waymark/core";

/** Entities by kind. */
export interface EntityMap {
  readonly task: Task;
  readonly team: Team;
  readonly folder: Folder;
  readonly project: Project;
  readonly member: Member;
  readonly section: Section;
  readonly label: Label;
  readonly view: SavedView;
  readonly template: Template;
  readonly display: DisplaySettings;
  readonly setting: Setting;
  readonly comment: Comment;
  readonly notification: Notification;
}

/** One of the synchronized entity kinds. */
export type EntityKind = keyof EntityMap;

/** Any synchronized entity. */
export type Entity = EntityMap[EntityKind];

/** Every entity kind, in dependency order (parents before children). */
export const ENTITY_KINDS: readonly EntityKind[] = [
  "team",
  "folder",
  "project",
  "member",
  "section",
  "label",
  "view",
  "template",
  "task",
  "display",
  "setting",
  "comment",
  "notification",
];

/** Entities by kind and id. */
export type Entities = {
  readonly [K in EntityKind]: ReadonlyMap<string, EntityMap[K]>;
};

/** All entities of one account. */
export interface WorkspaceState extends Entities {
  /** Whose workspace this is. */
  readonly userId: string;
}

/** One entity that changed; `entity` is null when it was purged. */
export type Change = {
  [K in EntityKind]: {
    readonly kind: K;
    readonly id: string;
    readonly entity: EntityMap[K] | null;
  };
}[EntityKind];

/** Makes workspace states, each from the one before. */
export class WorkspaceStates {
  /** A state with no entities. */
  static empty(userId = ""): WorkspaceState {
    return {
      userId,
      task: new Map(),
      team: new Map(),
      folder: new Map(),
      project: new Map(),
      member: new Map(),
      section: new Map(),
      label: new Map(),
      view: new Map(),
      template: new Map(),
      display: new Map(),
      setting: new Map(),
      comment: new Map(),
      notification: new Map(),
    };
  }

  /** Return a new state with the change applied. */
  static withChange(
    state: WorkspaceState,
    { kind, id, entity }: Change,
  ): WorkspaceState {
    const map: ReadonlyMap<string, Entity> = state[kind];
    // A change pairs a kind with an entity of that kind, so the map keeps its type.
    return { ...state, [kind]: WorkspaceStates.#updated(map, id, entity) };
  }

  /** The Inbox project, which every account has exactly one of. */
  static inboxOf(state: WorkspaceState): Project | undefined {
    return [...state.project.values()].find((project) => project.isInbox);
  }

  /** Copy a map with one entry set or removed. */
  static #updated<T>(
    map: ReadonlyMap<string, T>,
    id: string,
    value: T | null,
  ): ReadonlyMap<string, T> {
    const copy = new Map(map);
    if (value === null) {
      copy.delete(id);
    } else {
      copy.set(id, value);
    }
    return copy;
  }
}
