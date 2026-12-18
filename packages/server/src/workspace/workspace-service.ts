/** @file Applies commands for a user, persists the changes at a new revision, and serves changes since a revision. */

import { randomUUID } from "node:crypto";

import { keyBetween } from "@waymark/core";
import {
  applyCommand,
  CommandError,
  displaySchema,
  commentSchema,
  notificationSchema,
  settingSchema,
  ENTITY_KINDS,
  emptyState,
  labelSchema,
  projectSchema,
  sectionSchema,
  taskSchema,
  viewSchema,
  withChange,
  type Change,
  type Command,
  type EntityKind,
  type WorkspaceState,
} from "@waymark/sync";

import type { Clock } from "../shared/clock.js";
import type { EntityRow, SqliteStore } from "../store/index.js";

/** The outcome of one command in a batch. */
export interface CommandResult {
  readonly id: string;
  readonly status: "applied" | "rejected";
  readonly error: string | null;
}

/** Changes a client has not seen yet. */
export interface ChangeSet {
  readonly rev: number;
  /** True when the client's revision is newer than the server's: it must discard its copy and reload. */
  readonly reset: boolean;
  readonly changes: readonly (Change & { readonly rev: number })[];
}

/** Trash entries older than this are purged. */
const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const SCHEMAS = {
  task: taskSchema,
  project: projectSchema,
  section: sectionSchema,
  label: labelSchema,
  view: viewSchema,
  display: displaySchema,
  setting: settingSchema,
  comment: commentSchema,
  notification: notificationSchema,
} as const;

/** True when the text names an entity kind. */
function isKind(value: string): value is EntityKind {
  return (ENTITY_KINDS as readonly string[]).includes(value);
}

/** Decode a stored row into a change, validating the stored JSON against its schema. */
function decodeRow(row: EntityRow): Change | null {
  if (!isKind(row.kind)) {
    return null;
  }
  if (row.data === null) {
    return { kind: row.kind, id: row.id, entity: null };
  }
  const parsed = SCHEMAS[row.kind].safeParse(JSON.parse(row.data));
  // Each schema decodes its own kind, so the pairing below holds.
  return parsed.success
    ? ({ kind: row.kind, id: row.id, entity: parsed.data } as Change)
    : null;
}

/** The per-user command engine on top of the store. */
export class WorkspaceService {
  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #cache = new Map<string, WorkspaceState>();

  constructor(store: SqliteStore, clock: Clock) {
    this.#store = store;
    this.#clock = clock;
  }

  /** The current state of a user's workspace. */
  state(userId: string): WorkspaceState {
    const cached = this.#cache.get(userId);
    if (cached !== undefined) {
      return cached;
    }
    let state = emptyState();
    for (const row of this.#store.liveEntities(userId)) {
      const change = decodeRow(row);
      if (change !== null) {
        state = withChange(state, change);
      }
    }
    this.#cache.set(userId, state);
    return state;
  }

  /** Create the Inbox for a new user. Call inside the transaction that creates the user. */
  initialize(userId: string): void {
    const at = this.#clock.now().toISOString();
    const inbox = {
      id: randomUUID(),
      name: "Inbox",
      description: "",
      color: "slate",
      parentId: null,
      order: keyBetween(null, null),
      isInbox: true,
      favorite: false,
      archivedAt: null,
      collapsed: false,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    };
    this.#persist(userId, this.state(userId), [
      { kind: "project", id: inbox.id, entity: inbox },
    ]);
  }

  /** Apply a batch of commands in order. Commands seen before return their recorded outcome. */
  apply(userId: string, commands: readonly Command[]): CommandResult[] {
    return this.#store.transaction(() =>
      commands.map((command) => this.#applyOne(userId, command)),
    );
  }

  /** Apply one command inside the batch transaction. */
  #applyOne(userId: string, command: Command): CommandResult {
    const previous = this.#store.findCommand(userId, command.id);
    if (previous !== null) {
      return {
        id: command.id,
        status: previous.error === null ? "applied" : "rejected",
        error: previous.error,
      };
    }
    const state = this.state(userId);
    try {
      const result = applyCommand(state, command);
      const rev = this.#persist(userId, state, result.changes);
      this.#store.insertCommand(userId, command.id, { rev, error: null });
      return { id: command.id, status: "applied", error: null };
    } catch (error: unknown) {
      if (!(error instanceof CommandError)) {
        throw error;
      }
      const rev = this.#store.findUser({ id: userId })?.rev ?? 0;
      this.#store.insertCommand(userId, command.id, {
        rev,
        error: error.message,
      });
      return { id: command.id, status: "rejected", error: error.message };
    }
  }

  /** Write changes on top of `state` at the next revision and update the cache; returns the new revision. */
  #persist(
    userId: string,
    state: WorkspaceState,
    changes: readonly Change[],
  ): number {
    const rev = (this.#store.findUser({ id: userId })?.rev ?? 0) + 1;
    let next = state;
    for (const change of changes) {
      next = withChange(next, change);
      this.#store.putEntity(userId, {
        kind: change.kind,
        id: change.id,
        rev,
        data: change.entity === null ? null : JSON.stringify(change.entity),
      });
    }
    this.#store.setUserRev(userId, rev);
    this.#cache.set(userId, next);
    return rev;
  }

  /** Changes after `since`, and the current revision. */
  changesSince(userId: string, since: number): ChangeSet {
    const rev = this.#store.findUser({ id: userId })?.rev ?? 0;
    const reset = since > rev;
    const rows = this.#store.entitiesSince(userId, reset ? 0 : since);
    const changes = rows.flatMap((row) => {
      const change = decodeRow(row);
      return change === null ? [] : [{ ...change, rev: row.rev }];
    });
    return { rev, reset, changes };
  }

  /** Ids of the files a user's comments point at, trashed comments included. */
  attachmentIds(userId: string): ReadonlySet<string> {
    return new Set(
      [...this.state(userId).comment.values()].flatMap((comment) =>
        comment.attachments.map((attachment) => attachment.id),
      ),
    );
  }

  /** Purge entities that have been in the trash longer than the retention period; returns how many. */
  purgeExpiredTrash(): number {
    const cutoff = new Date(
      this.#clock.now().getTime() - TRASH_RETENTION_MS,
    ).toISOString();
    let purged = 0;
    for (const userId of this.#store.userIds()) {
      const expired = [...ENTITY_KINDS]
        .reverse()
        .flatMap((kind) =>
          [...this.state(userId)[kind].values()]
            .filter(
              (entity) =>
                entity.deletedAt !== null && entity.deletedAt < cutoff,
            )
            .map((entity) => ({ kind, id: entity.id })),
        );
      for (const { kind, id } of expired) {
        // Purging a parent also purges its dependents, so skip entries that are already gone.
        if (this.state(userId)[kind].has(id)) {
          const command: Command = {
            id: randomUUID(),
            type: "purge",
            kind,
            entityId: id,
          };
          purged += this.apply(userId, [command]).filter(
            (result) => result.status === "applied",
          ).length;
        }
      }
    }
    return purged;
  }

  /** Drop the cached state of a user who was removed. */
  forget(userId: string): void {
    this.#cache.delete(userId);
  }

  /** Drop cached state, for example after a restore from backup. */
  invalidate(): void {
    this.#cache.clear();
  }
}
