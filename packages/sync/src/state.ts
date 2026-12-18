/** @file The synchronized workspace state and the entity kinds it holds. */

import type {
  Comment,
  DisplaySettings,
  Label,
  Notification,
  Project,
  SavedView,
  Section,
  Setting,
  Task,
} from "@waymark/core";

/** Entities by kind. */
export interface EntityMap {
  readonly task: Task;
  readonly project: Project;
  readonly section: Section;
  readonly label: Label;
  readonly view: SavedView;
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
  "project",
  "section",
  "label",
  "view",
  "task",
  "display",
  "setting",
  "comment",
  "notification",
];

/** All entities of one account, keyed by kind and id. */
export type WorkspaceState = {
  readonly [K in EntityKind]: ReadonlyMap<string, EntityMap[K]>;
};

/** A state with no entities. */
export function emptyState(): WorkspaceState {
  return {
    task: new Map(),
    project: new Map(),
    section: new Map(),
    label: new Map(),
    view: new Map(),
    display: new Map(),
    setting: new Map(),
    comment: new Map(),
    notification: new Map(),
  };
}

/** One entity that changed; `entity` is null when it was purged. */
export type Change = {
  [K in EntityKind]: {
    readonly kind: K;
    readonly id: string;
    readonly entity: EntityMap[K] | null;
  };
}[EntityKind];

/** Return a new state with the change applied. */
export function withChange(
  state: WorkspaceState,
  change: Change,
): WorkspaceState {
  switch (change.kind) {
    case "task":
      return { ...state, task: updated(state.task, change.id, change.entity) };
    case "project":
      return {
        ...state,
        project: updated(state.project, change.id, change.entity),
      };
    case "section":
      return {
        ...state,
        section: updated(state.section, change.id, change.entity),
      };
    case "label":
      return {
        ...state,
        label: updated(state.label, change.id, change.entity),
      };
    case "view":
      return { ...state, view: updated(state.view, change.id, change.entity) };
    case "display":
      return {
        ...state,
        display: updated(state.display, change.id, change.entity),
      };
    case "setting":
      return {
        ...state,
        setting: updated(state.setting, change.id, change.entity),
      };
    case "comment":
      return {
        ...state,
        comment: updated(state.comment, change.id, change.entity),
      };
    case "notification":
      return {
        ...state,
        notification: updated(state.notification, change.id, change.entity),
      };
  }
}

/** Copy a map with one entry set or removed. */
function updated<T>(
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

/** The Inbox project, which every account has exactly one of. */
export function inboxOf(state: WorkspaceState): Project | undefined {
  return [...state.project.values()].find((project) => project.isInbox);
}
