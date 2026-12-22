/** @file Applies commands for a user, persists the changes at a new revision, and serves changes since a revision. */

import { randomUUID } from "node:crypto";

import { z } from "zod";

import { formatIsoDate, keyBetween, type Notification } from "@waymark/core";
import {
  applyCommand,
  attachmentSchema,
  checkAccess,
  CommandError,
  decodeCommand,
  displaySchema,
  commentSchema,
  notificationSchema,
  settingSchema,
  ENTITY_KINDS,
  emptyState,
  folderSchema,
  holdsLive,
  labelSchema,
  memberSchema,
  projectSchema,
  sectionSchema,
  mutedNewsOf,
  signCommand,
  taskSchema,
  teamSchema,
  templateSchema,
  viewSchema,
  timeZoneOf,
  validateChanges,
  withChange,
  type Applied,
  type Change,
  type Command,
  type EntityKind,
  type WorkspaceState,
} from "@waymark/sync";

import type { Clock } from "../shared/clock.js";
import type { EntityRow, SqliteStore } from "../store/index.js";

import { activityFor, type ActivityDraft } from "./activity.js";
import { changesFor, recipients } from "./fan-out.js";
import { newsFor, type News } from "./news.js";

/** The outcome of one command in a batch. */
export interface CommandResult {
  readonly id: string;
  readonly status: "applied" | "rejected";
  readonly error: string | null;
}

/** Changes a client has not seen yet. */
export interface ChangeSet {
  readonly rev: number;
  /** Names the run of revisions this one belongs to; a restored backup starts another. */
  readonly epoch: string;
  /**
   * True when the client's revision is newer than the server's, of another epoch, or too old to
   * hear of every removal: it must discard its copy and take this one.
   */
  readonly reset: boolean;
  readonly changes: readonly (Change & { readonly rev: number })[];
}

/** How long the server remembers which changes it applied and what was removed for good. */
const CHANGE_RETENTION_MS = 365 * 24 * 60 * 60 * 1000;

/** Trash entries older than this are purged. */
const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

const SCHEMAS = {
  team: teamSchema,
  folder: folderSchema,
  task: taskSchema,
  project: projectSchema,
  member: memberSchema,
  section: sectionSchema,
  label: labelSchema,
  view: viewSchema,
  template: templateSchema,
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
  const value = parseRow(row.data);
  const schema = SCHEMAS[row.kind];
  const parsed = schema.safeParse(value);
  const result = parsed.success ? parsed : schema.safeParse(mended(value));
  // Each schema decodes its own kind, so the pairing below holds.
  return result.success
    ? ({ kind: row.kind, id: row.id, entity: result.data } as Change)
    : null;
}

/** Parse stored JSON; a damaged row reads as nothing, so it cannot take the account with it. */
function parseRow(data: string): unknown {
  try {
    return JSON.parse(data) as unknown;
  } catch {
    return null;
  }
}

/**
 * An entity kept by an earlier version, without what later ones refuse: dates that do not
 * exist, reminders at such dates, and attachments whose id is not a file's.
 */
function mended(value: unknown): unknown {
  if (typeof value !== "object" || value === null) {
    return value;
  }
  const entity = new Map<string, unknown>(Object.entries(value));
  const { deadline, due, reminders } = taskSchema.shape;
  for (const [field, schema] of Object.entries({ deadline, due })) {
    if (entity.has(field) && !schema.safeParse(entity.get(field)).success) {
      entity.set(field, null);
    }
  }
  const lists = {
    attachments: z.array(attachmentSchema),
    reminders,
  };
  for (const [field, schema] of Object.entries(lists)) {
    const items = entity.get(field);
    if (Array.isArray(items)) {
      entity.set(
        field,
        items.filter((item) => schema.safeParse([item]).success),
      );
    }
  }
  return Object.fromEntries(entity);
}

/** Kinds only one person has, whose ids are names such as `theme` and not unique. */
const PERSONAL_KINDS: ReadonlySet<EntityKind> = new Set([
  "member",
  "display",
  "setting",
  "notification",
]);

/** Told about a user's notifications as they appear, to deliver them outside the app. */
export type Deliver = (
  userId: string,
  notifications: readonly Notification[],
) => void;

/** Told what someone did, inside the transaction that keeps it. */
export type Watch = (
  actorId: string,
  entries: readonly ActivityDraft[],
) => void;

/** The per-user command engine on top of the store. */
export class WorkspaceService {
  readonly #store: SqliteStore;
  readonly #clock: Clock;
  readonly #cache = new Map<string, WorkspaceState>();
  /** News written in the open transaction, delivered once it is kept. */
  readonly #undelivered: (readonly [string, Notification])[] = [];
  /** What was recorded in the open transaction, for the watcher. */
  readonly #recorded: (readonly [string, readonly ActivityDraft[]])[] = [];
  #isOpen = false;
  #deliver: Deliver = () => undefined;
  #watch: Watch = () => undefined;

  constructor(store: SqliteStore, clock: Clock) {
    this.#store = store;
    this.#clock = clock;
  }

  /** Choose who is told about news as it appears. */
  onNews(deliver: Deliver): void {
    this.#deliver = deliver;
  }

  /** Choose who is told what people do, once everyone's copies are up to date. */
  onActivity(watch: Watch): void {
    this.#watch = watch;
  }

  /** The current state of a user's workspace. */
  state(userId: string): WorkspaceState {
    const cached = this.#cache.get(userId);
    if (cached !== undefined) {
      return cached;
    }
    let state = emptyState(userId);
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
    return this.atomically(() =>
      commands.map((command) =>
        this.#applyOne(
          userId,
          signCommand(this.state(userId), command, userId),
        ),
      ),
    );
  }

  /**
   * Apply the commands that `build` makes from a user's workspace, all or none.
   * @returns The workspace afterwards.
   * @throws CommandError when one of them cannot be applied.
   */
  act(
    userId: string,
    build: (state: WorkspaceState) => readonly Command[],
  ): WorkspaceState {
    return this.atomically(() => {
      for (const built of build(this.state(userId))) {
        const decoded = decodeCommand(built);
        if (!decoded.ok) {
          throw new CommandError("invalid", decoded.error);
        }
        const { error } = this.#applyOne(
          userId,
          signCommand(this.state(userId), decoded.command, userId),
        );
        if (error !== null) {
          throw new CommandError("invalid", error);
        }
      }
      return this.state(userId);
    });
  }

  /**
   * Run `work` in a transaction; if it fails, nothing is kept, in storage or in memory. Inside
   * another one it is a part of that, so its failure must not be caught in between.
   */
  atomically<T>(work: () => T): T {
    if (this.#isOpen) {
      return work();
    }
    let result: T;
    this.#isOpen = true;
    try {
      result = this.#store.transaction(() => {
        const value = work();
        for (const [actorId, entries] of this.#recorded.splice(0)) {
          this.#watch(actorId, entries);
        }
        return value;
      });
    } catch (error: unknown) {
      this.invalidate();
      this.#undelivered.length = 0;
      this.#recorded.length = 0;
      throw error;
    } finally {
      this.#isOpen = false;
    }
    for (const [userId, notification] of this.#undelivered.splice(0)) {
      this.#deliver(userId, [notification]);
    }
    return result;
  }

  /** Tell a user what someone else did, unless they muted it. Call inside `atomically`. */
  tell(userId: string, actorId: string, news: readonly News[]): void {
    const state = this.state(userId);
    const muted = mutedNewsOf(state);
    const at = this.#clock.now().toISOString();
    const notifications = news
      .filter(
        ({ event, taskId }) =>
          !muted.has(event) && (taskId === null || state.task.has(taskId)),
      )
      .map((item): Notification => ({
        ...item,
        id: randomUUID(),
        createdAt: at,
        updatedAt: at,
        deletedAt: null,
        actor: this.#store.findUser({ id: actorId })?.name ?? "",
        at,
        readAt: null,
        snoozedUntil: null,
      }));
    this.write(
      userId,
      notifications.map((entity) => ({
        kind: "notification",
        id: entity.id,
        entity,
      })),
    );
    this.#undelivered.push(
      ...notifications.map((entity) => [userId, entity] as const),
    );
  }

  /** Record what someone did in the history. Call inside `atomically`. */
  record(actorId: string, entries: readonly ActivityDraft[]): void {
    const actor = this.#store.findUser({ id: actorId })?.name ?? "";
    const at = this.#clock.now().toISOString();
    for (const entry of entries) {
      this.#store.insertActivity({ ...entry, at, actorId, actor });
    }
    this.#recorded.push([actorId, entries]);
  }

  /** Write changes the server itself decided on, such as a new member. Call inside `atomically`. */
  write(userId: string, changes: readonly Change[]): void {
    if (changes.length > 0) {
      this.#persist(userId, this.state(userId), changes);
    }
  }

  /**
   * Write changes that came from outside, such as an import. Call inside `atomically`.
   * @throws CommandError when they break a rule of the workspace.
   */
  adopt(userId: string, changes: readonly Change[]): void {
    this.write(userId, changes);
    validateChanges(this.state(userId), changes);
  }

  /** Apply one command inside the batch transaction. */
  #applyOne(userId: string, command: Command, checked = true): CommandResult {
    const previous = this.#store.findCommand(userId, command.id);
    if (previous !== null) {
      return {
        id: command.id,
        status: previous.error === null ? "applied" : "rejected",
        error: previous.error,
      };
    }
    const at = this.#clock.now().toISOString();
    const state = this.state(userId);
    try {
      const result = applyCommand(state, command);
      if (checked) {
        checkAccess(state, result.state, result.changes, userId);
        this.#checkClaims(userId, state, result.changes);
      }
      const rev = this.#accept(userId, state, command, result);
      this.#store.insertCommand(userId, command.id, { rev, error: null }, at);
      return { id: command.id, status: "applied", error: null };
    } catch (error: unknown) {
      if (!(error instanceof CommandError)) {
        throw error;
      }
      const rev = this.#store.findUser({ id: userId })?.rev ?? 0;
      this.#store.insertCommand(
        userId,
        command.id,
        { rev, error: error.message },
        at,
      );
      return { id: command.id, status: "rejected", error: error.message };
    }
  }

  /**
   * Refuse ids that would reach what belongs to someone else: devices make ids, so a command
   * can name anything.
   * @throws CommandError when a new entity has a used id, or a comment points at a stranger's file.
   */
  #checkClaims(
    userId: string,
    before: WorkspaceState,
    changes: readonly Change[],
  ): void {
    for (const { kind, id, entity } of changes) {
      if (entity === null || PERSONAL_KINDS.has(kind)) {
        continue;
      }
      if (!before[kind].has(id) && this.#store.idTaken(userId, kind, id)) {
        throw new CommandError("invalid", "That id is already used");
      }
      if (kind === "comment" && "attachments" in entity) {
        this.#checkFiles(userId, entity.attachments);
      }
    }
  }

  /** Refuse files the user neither stored nor sees in a comment already. */
  #checkFiles(userId: string, files: readonly { readonly id: string }[]): void {
    for (const { id } of files) {
      if (
        this.#store.findFile(id)?.userId !== userId &&
        !this.attachmentIds(userId).has(id)
      ) {
        throw new CommandError(
          "invalid",
          "An attached file is not on the server; attach it again",
        );
      }
    }
  }

  /** Count the tasks someone completed on the day they saw, and take back the ones reopened. */
  #tally(
    userId: string,
    state: WorkspaceState,
    command: Command,
    entries: readonly ActivityDraft[],
  ): void {
    for (const { event, entityId, projectId } of entries) {
      if (event === "completed") {
        const day =
          command.type === "complete" ? command.today : this.#today(state);
        this.#store.insertCompletion(userId, day, entityId, projectId);
      } else if (event === "reopened") {
        this.#store.deleteLastCompletion(entityId);
      }
    }
  }

  /** Today's date where the user is. */
  #today(state: WorkspaceState): string {
    const now = this.#clock.now().getTime();
    return formatIsoDate(timeZoneOf(state).local(now).date);
  }

  /** Keep a command's changes: in the user's workspace, the history, and everyone else's copies. */
  #accept(
    userId: string,
    before: WorkspaceState,
    command: Command,
    { state: after, changes }: Applied,
  ): number {
    const rev = this.#persist(userId, before, changes);
    const entries = activityFor(before, after, command, changes);
    this.record(userId, entries);
    this.#tally(userId, after, command, entries);
    for (const { kind, id, entity } of changes) {
      if (entity === null && !PERSONAL_KINDS.has(kind)) {
        this.#store.deleteActivityOf(id);
        this.#store.forgetCompletionsOf(id);
      }
    }
    for (const other of recipients(before, after, changes, userId)) {
      const own = this.state(other);
      this.write(other, changesFor(other, own, before, after, changes));
      this.tell(other, userId, newsFor(other, before, after, changes));
    }
    return rev;
  }

  /** Write changes on top of `state` at the next revision and update the cache; returns the new revision. */
  #persist(
    userId: string,
    state: WorkspaceState,
    changes: readonly Change[],
  ): number {
    const rev = (this.#store.findUser({ id: userId })?.rev ?? 0) + 1;
    const at = this.#clock.now().toISOString();
    let next = state;
    for (const change of changes) {
      next = withChange(next, change);
      const data =
        change.entity === null ? null : JSON.stringify(change.entity);
      this.#store.putEntity(
        userId,
        { kind: change.kind, id: change.id, rev, data },
        at,
      );
    }
    this.#store.setUserRev(userId, rev);
    this.#cache.set(userId, next);
    return rev;
  }

  /** Names this run of revisions. */
  epoch(): string {
    return this.#store.epoch();
  }

  /**
   * Changes after `since`, and the current revision.
   * @param seen - The epoch the device last saw. With another one, or none, its revision means
   *   nothing here, so it gets everything.
   */
  changesSince(userId: string, since: number, seen?: string): ChangeSet {
    const rev = this.#store.findUser({ id: userId })?.rev ?? 0;
    const epoch = this.#store.epoch();
    const reset =
      since > rev ||
      (since > 0 &&
        // It would not hear of removals that are forgotten by now.
        (seen !== epoch || since < this.#store.forgottenRev(userId)));
    const from = reset ? 0 : since;
    // A device that starts afresh has nothing to remove.
    const rows = this.#store
      .entitiesSince(userId, from)
      .filter(({ data }) => from > 0 || data !== null);
    const changes = rows.flatMap((row) => {
      const change = decodeRow(row);
      return change === null ? [] : [{ ...change, rev: row.rev }];
    });
    return { rev, epoch, reset, changes };
  }

  /** Ids of the files a user's comments point at, trashed comments included. */
  attachmentIds(userId: string): ReadonlySet<string> {
    return new Set(
      [...this.state(userId).comment.values()].flatMap((comment) =>
        comment.attachments.map((attachment) => attachment.id),
      ),
    );
  }

  /** Ids of the files anyone's comments point at, leaving out one user's when they are being removed. */
  filesInUse(exceptUserId?: string): ReadonlySet<string> {
    return new Set(
      this.#store
        .userIds()
        .filter((userId) => userId !== exceptUserId)
        .flatMap((userId) => [...this.attachmentIds(userId)]),
    );
  }

  /** Forget what devices were told over a year ago; returns how many records went. */
  forgetOldChanges(): number {
    const cutoff = this.#clock.now().getTime() - CHANGE_RETENTION_MS;
    return this.#store.forgetBefore(new Date(cutoff).toISOString());
  }

  /** Purge entities that have been in the trash longer than the retention period; returns how many. */
  purgeExpiredTrash(): number {
    const cutoff = new Date(
      this.#clock.now().getTime() - TRASH_RETENTION_MS,
    ).toISOString();
    let purged = 0;
    for (const userId of this.#store.userIds()) {
      const expired = [...ENTITY_KINDS]
        .filter((kind) => kind !== "member")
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
        // Purging a parent also purges its dependents, so skip entries that are already gone,
        // and keep a parent whose dependents are still in use.
        const state = this.state(userId);
        if (state[kind].has(id) && !holdsLive(state, kind, id)) {
          const command: Command = {
            id: randomUUID(),
            type: "purge",
            kind,
            entityId: id,
          };
          // Old trash goes whoever put it there, so no role is checked.
          const result = this.atomically(() =>
            this.#applyOne(userId, command, false),
          );
          purged += result.status === "applied" ? 1 : 0;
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
