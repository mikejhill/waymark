/** @file Apply commands to a workspace state. The same code runs on the server and in clients (P3). */

import {
  ValidationError,
  advance,
  formatIsoDate,
  formatRecurrence,
  formatTime,
  parseIsoDate,
  parseTime,
  type Task,
} from "@waymark/core";

import {
  occurrenceOf,
  type Command,
  type PutTarget,
  type UpdateTarget,
} from "./commands.js";
import { membersOf } from "./access.js";
import { CommandError } from "./errors.js";
import {
  inboxOf,
  withChange,
  type Change,
  type Entities,
  type EntityKind,
  type EntityMap,
  type WorkspaceState,
} from "./state.js";
import { MAX_DUE_TEXT } from "./schemas.js";
import { timeZoneOf } from "./settings.js";
import { validateChanges } from "./validate.js";

/** The result of applying one command. */
export interface Applied {
  readonly state: WorkspaceState;
  readonly changes: readonly Change[];
}

/** Accumulates changes while a command runs. */
class Draft {
  #state: WorkspaceState;
  readonly #changes = new Map<string, Change>();

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The state with every change so far. */
  get state(): WorkspaceState {
    return this.#state;
  }

  /** Every change so far, one per entity. */
  get changes(): Change[] {
    return [...this.#changes.values()];
  }

  /** Record a change. */
  set(change: Change): void {
    this.#state = withChange(this.#state, change);
    this.#changes.set(`${change.kind}:${change.id}`, change);
  }

  /** Look up an entity, failing when it does not exist. */
  require<K extends EntityKind>(kind: K, id: string): EntityMap[K] {
    const entities: Entities = this.#state;
    const map: ReadonlyMap<string, EntityMap[K]> = entities[kind];
    const entity = map.get(id);
    if (entity === undefined) {
      throw new CommandError("notFound", `No ${kind} with id ${id}`);
    }
    return entity;
  }
}

/** Build a change; the one place a kind and its entity type are tied together. */
function changeOf<K extends EntityKind>(
  kind: K,
  id: string,
  entity: EntityMap[K] | null,
): Change {
  // TypeScript cannot correlate K across the union, so this cast is checked by the signature instead.
  return { kind, id, entity } as Change;
}

/** Remove keys whose value is undefined, so a partial update never clears a field by accident. */
function defined<T extends object>(changes: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(changes).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

/** Ids of a task's descendants. */
function descendants(state: WorkspaceState, taskId: string): string[] {
  const ids: string[] = [];
  const queue = [taskId];
  for (
    let current = queue.shift();
    current !== undefined;
    current = queue.shift()
  ) {
    for (const task of state.task.values()) {
      if (task.parentId === current) {
        ids.push(task.id);
        queue.push(task.id);
      }
    }
  }
  return ids;
}

/** Ids of a project's sub-projects, at any depth. */
function subProjects(state: WorkspaceState, projectId: string): string[] {
  const ids: string[] = [];
  const queue = [projectId];
  for (
    let current = queue.shift();
    current !== undefined;
    current = queue.shift()
  ) {
    for (const project of state.project.values()) {
      if (project.parentId === current) {
        ids.push(project.id);
        queue.push(project.id);
      }
    }
  }
  return ids;
}

/** Every entity of a kind that passes a test, as changes that keep it as it is. */
function those<K extends EntityKind>(
  state: WorkspaceState,
  kind: K,
  test: (entity: EntityMap[K]) => boolean,
): Change[] {
  const entities: Entities = state;
  const map: ReadonlyMap<string, EntityMap[K]> = entities[kind];
  return [...map.values()]
    .filter(test)
    .map((entity) => changeOf(kind, entity.id, entity));
}

/** Projects with their sections and tasks. */
function withContents(
  state: WorkspaceState,
  projectIds: readonly string[],
): Change[] {
  const ids = new Set(projectIds);
  return [
    ...those(state, "project", ({ id }) => ids.has(id)),
    ...those(state, "section", ({ projectId }) => ids.has(projectId)),
    ...those(state, "task", ({ projectId }) => ids.has(projectId)),
  ];
}

/** Everything in a team. */
function teamContents(state: WorkspaceState, teamId: string): Change[] {
  const inTeam = (entity: {
    readonly teamId?: string | null | undefined;
  }): boolean => entity.teamId === teamId;
  return [
    ...those(state, "folder", inTeam),
    ...those(state, "label", inTeam),
    ...those(state, "view", inTeam),
    ...those(state, "template", inTeam),
    ...withContents(
      state,
      [...state.project.values()].filter(inTeam).map(({ id }) => id),
    ),
  ];
}

/** What an entity holds, which goes to the trash and back with it. */
function contentsOf(
  state: WorkspaceState,
  kind: EntityKind,
  id: string,
): Change[] {
  if (kind === "team") {
    return teamContents(state, id);
  }
  if (kind === "project") {
    return withContents(state, [id, ...subProjects(state, id)]);
  }
  if (kind === "section") {
    return those(state, "task", ({ sectionId }) => sectionId === id);
  }
  const ids = new Set(kind === "task" ? descendants(state, id) : []);
  return those(state, "task", (task) => ids.has(task.id));
}

/** Every entity a delete, restore, or purge of `kind`/`id` also affects, the entity itself first. */
function dependents(
  state: WorkspaceState,
  kind: EntityKind,
  id: string,
): Change[] {
  const refs = [
    ...those(state, kind, (entity) => entity.id === id),
    ...contentsOf(state, kind, id).filter(
      (change) => change.kind !== kind || change.id !== id,
    ),
  ];
  return [...refs, ...attachedTo(state, refs)];
}

/** Comments and notifications of the tasks, projects, and team among `refs`, which go with them to the trash and back. */
function attachedTo(state: WorkspaceState, refs: readonly Change[]): Change[] {
  const owners = new Set(
    refs
      .filter(({ kind }) => ["task", "project", "team"].includes(kind))
      .map((ref) => ref.id),
  );
  if (owners.size === 0) {
    return [];
  }
  const comments = [...state.comment.values()]
    .filter((comment) => owners.has(comment.taskId ?? comment.projectId ?? ""))
    .map((comment) => changeOf("comment", comment.id, comment));
  const notifications = [...state.notification.values()]
    .filter(({ taskId, projectId, teamId }) =>
      owners.has(taskId ?? projectId ?? teamId ?? ""),
    )
    .map((notification) =>
      changeOf("notification", notification.id, notification),
    );
  return [...comments, ...notifications];
}

/** Set `deletedAt` on an entity, keeping its kind. */
function withDeletedAt(
  change: Change,
  deletedAt: string | null,
  at: string,
): Change {
  if (change.entity === null) {
    return change;
  }
  return changeOf(change.kind, change.id, {
    ...change.entity,
    deletedAt,
    updatedAt: at,
  });
}

/** Apply `put`. */
function applyPut(draft: Draft, target: PutTarget): void {
  draft.set(changeOf(target.kind, target.value.id, target.value));
}

/** Merge field changes into an entity of the same kind; the command schema guarantees the fields belong to it. */
function merge<K extends EntityKind>(
  current: EntityMap[K],
  changes: object,
  at: string,
): EntityMap[K] {
  return { ...current, ...defined(changes), updatedAt: at };
}

/** Apply `update`. */
function applyUpdate(draft: Draft, target: UpdateTarget, at: string): void {
  const current = draft.require(target.kind, target.id);
  draft.set(
    changeOf(
      target.kind,
      target.id,
      merge<UpdateTarget["kind"]>(current, target.changes, at),
    ),
  );
}

/** Apply `delete`: trash the entity and its dependents that are not already trashed. */
function applyDelete(
  draft: Draft,
  kind: EntityKind,
  id: string,
  at: string,
): void {
  if (kind === "project" && draft.require("project", id).isInbox) {
    throw new CommandError("forbidden", "The Inbox cannot be deleted");
  }
  draft.require(kind, id);
  for (const change of dependents(draft.state, kind, id)) {
    if (change.entity?.deletedAt === null) {
      draft.set(withDeletedAt(change, at, at));
    }
  }
}

/** Whether something is in the trash; what does not exist is not. */
function isTrashed(
  entity: { readonly deletedAt: string | null } | undefined,
): boolean {
  return (entity?.deletedAt ?? null) !== null;
}

/** Take a restored task out of a parent or section that is still in the trash. */
function rehomeTask(draft: Draft, id: string): void {
  const task = draft.require("task", id);
  const { state } = draft;
  const parentId = isTrashed(state.task.get(task.parentId ?? ""))
    ? null
    : task.parentId;
  const sectionId = isTrashed(state.section.get(task.sectionId ?? ""))
    ? null
    : task.sectionId;
  if (parentId !== task.parentId || sectionId !== task.sectionId) {
    draft.set(changeOf("task", id, { ...task, parentId, sectionId }));
  }
}

/** Take a restored project out of a parent that is still in the trash. */
function rehomeProject(draft: Draft, id: string): void {
  const project = draft.require("project", id);
  if (isTrashed(draft.state.project.get(project.parentId ?? ""))) {
    draft.set(changeOf("project", id, { ...project, parentId: null }));
  }
}

/** Find a place for something restored when what held it is still in the trash. */
function rehome(draft: Draft, kind: EntityKind, id: string, at: string): void {
  if (kind === "project") {
    rehomeProject(draft, id);
    return;
  }
  if (kind !== "task" && kind !== "section") {
    return;
  }
  // Its project comes back too, or what was restored would be nowhere to be seen.
  const { projectId } = draft.require(kind, id);
  const project = draft.require("project", projectId);
  if (isTrashed(project)) {
    draft.set(withDeletedAt(changeOf("project", projectId, project), null, at));
    rehomeProject(draft, projectId);
  }
  if (kind === "task") {
    rehomeTask(draft, id);
  }
}

/** Kinds that mean nothing without what they belong to, so they are no reason to keep it. */
const ATTACHED_KINDS: ReadonlySet<EntityKind> = new Set([
  "comment",
  "member",
  "notification",
]);

/**
 * Whether something holds anything that is not in the trash, so that removing it would lose
 * that. What `except` names does not count.
 */
export function holdsLive(
  state: WorkspaceState,
  kind: EntityKind,
  id: string,
  except: ReadonlySet<string> = new Set(),
): boolean {
  return dependents(state, kind, id).some(
    (held) =>
      !ATTACHED_KINDS.has(held.kind) &&
      !except.has(`${held.kind}:${held.id}`) &&
      held.entity?.deletedAt === null,
  );
}

/** Apply `restore`: bring back the entity and the dependents trashed at the same moment. */
function applyRestore(
  draft: Draft,
  kind: EntityKind,
  id: string,
  at: string,
): void {
  const deletedAt = draft.require(kind, id).deletedAt;
  if (deletedAt === null) {
    return;
  }
  const restored = dependents(draft.state, kind, id).filter(
    (change) => change.entity?.deletedAt === deletedAt,
  );
  for (const change of restored) {
    draft.set(withDeletedAt(change, null, at));
  }
  for (const change of restored) {
    rehome(draft, change.kind, change.id, at);
  }
}

/** Leave the projects of a folder that is gone in their team. */
function emptyFolder(draft: Draft, folderId: string): void {
  for (const project of draft.state.project.values()) {
    if (project.folderId === folderId) {
      draft.set(
        changeOf("project", project.id, { ...project, folderId: null }),
      );
    }
  }
}

/** Apply `purge`: remove the entity and its dependents permanently. */
function applyPurge(draft: Draft, kind: EntityKind, id: string): void {
  if (kind === "project" && draft.require("project", id).isInbox) {
    throw new CommandError("forbidden", "The Inbox cannot be deleted");
  }
  draft.require(kind, id);
  const purged = dependents(draft.state, kind, id);
  const ids = new Set(purged.map((change) => change.id));
  for (const member of draft.state.member.values()) {
    if (ids.has(member.projectId)) {
      draft.set(changeOf("member", member.id, null));
    }
  }
  for (const change of purged) {
    draft.set(changeOf(change.kind, change.id, null));
  }
  if (kind === "folder") {
    emptyFolder(draft, id);
  }
}

/** Mark a task and its open descendants complete. */
function completeTree(draft: Draft, task: Task, at: string): void {
  for (const id of [task.id, ...descendants(draft.state, task.id)]) {
    const current = draft.require("task", id);
    if (current.completedAt === null && current.deletedAt === null) {
      const entity: Task = {
        ...current,
        completedAt: at,
        completionCount: current.completionCount + 1,
        updatedAt: at,
      };
      draft.set({ kind: "task", id, entity });
    }
  }
}

/** Advance a recurring task to its next occurrence, or complete it when the rule has ended. */
function advanceRecurring(
  draft: Draft,
  task: Task,
  at: string,
  today: string,
): void {
  const due = task.due;
  const rule = due?.recurrence ?? null;
  if (due === null || rule === null) {
    completeTree(draft, task, at);
    return;
  }
  const next = advance(
    rule,
    parseIsoDate(due.date),
    due.time === null ? null : parseTime(due.time),
    {
      today: parseIsoDate(today),
      at: Date.parse(at),
      zone: timeZoneOf(draft.state),
    },
    formatIsoDate,
  );
  if (next === null) {
    completeTree(draft, task, at);
    return;
  }
  const nextDue = {
    date: formatIsoDate(next.date),
    time: next.time === null ? null : formatTime(next.time),
    recurrence: { ...rule, anchor: next.anchor },
    text: "",
  };
  const text = formatRecurrence(nextDue.recurrence, nextDue);
  const entity: Task = {
    ...task,
    due: { ...nextDue, text: text.length > MAX_DUE_TEXT ? "" : text },
    completionCount: task.completionCount + 1,
    updatedAt: at,
  };
  draft.set({ kind: "task", id: task.id, entity });
}

/** Apply `complete`. */
function applyComplete(
  draft: Draft,
  command: Extract<Command, { type: "complete" }>,
): void {
  const { taskId, at, today, occurrence } = command;
  const task = draft.require("task", taskId);
  // The occurrence this device saw was completed or changed elsewhere: completing it again would skip one.
  if (occurrence !== undefined && occurrenceOf(task) !== occurrence) {
    return;
  }
  if (task.uncompletable) {
    throw new CommandError(
      "invalid",
      "This task has no checkbox and cannot be completed",
    );
  }
  if (task.completedAt !== null) {
    return;
  }
  advanceRecurring(draft, task, at, today);
}

/** Apply `uncomplete`, reopening completed ancestors so the task is visible again. */
function applyUncomplete(draft: Draft, taskId: string, at: string): void {
  let task: Task | undefined = draft.require("task", taskId);
  while (task !== undefined) {
    if (task.completedAt !== null) {
      draft.set({
        kind: "task",
        id: task.id,
        entity: { ...task, completedAt: null, updatedAt: at },
      });
    }
    task =
      task.parentId === null ? undefined : draft.state.task.get(task.parentId);
  }
}

/** Run the command against a draft. */
function run(draft: Draft, command: Command): void {
  switch (command.type) {
    case "put":
      applyPut(draft, command.target);
      return;
    case "update":
      applyUpdate(draft, command.target, command.at);
      return;
    case "delete":
      applyDelete(draft, command.kind, command.entityId, command.at);
      return;
    case "restore":
      applyRestore(draft, command.kind, command.entityId, command.at);
      return;
    case "purge":
      applyPurge(draft, command.kind, command.entityId);
      return;
    case "complete":
      applyComplete(draft, command);
      return;
    case "completeForever":
      completeTree(draft, draft.require("task", command.taskId), command.at);
      return;
    case "uncomplete":
      applyUncomplete(draft, command.taskId, command.at);
      return;
    case "react":
      applyReact(draft, command);
      return;
  }
}

/** Apply `react`: add or take back one person's reaction. The comment does not count as edited. */
function applyReact(
  draft: Draft,
  { commentId, userId, emoji, on }: Extract<Command, { type: "react" }>,
): void {
  const comment = draft.require("comment", commentId);
  const before = comment.reactions ?? [];
  const known = before.some((reaction) => reaction.emoji === emoji);
  const reactions = (known ? before : [...before, { emoji, userIds: [] }])
    .map((reaction) => {
      if (reaction.emoji !== emoji) {
        return reaction;
      }
      const others = reaction.userIds.filter((id) => id !== userId);
      return { emoji, userIds: on ? [...others, userId] : others };
    })
    .filter((reaction) => reaction.userIds.length > 0);
  draft.set({
    kind: "comment",
    id: commentId,
    entity: { ...comment, reactions },
  });
}

/** The tasks a draft touched: changed ones, and those in changed projects, which may have new members. */
function touchedTasks(draft: Draft): Task[] {
  const ids = new Set(
    draft.changes
      .filter(({ kind }) => kind === "task" || kind === "project")
      .map(({ id }) => id),
  );
  return ids.size === 0
    ? []
    : [...draft.state.task.values()].filter(
        (task) => ids.has(task.id) || ids.has(task.projectId),
      );
}

/** Clear the assignee of each touched task whose project that person does not have. */
function settleAssignees(draft: Draft): void {
  for (const task of touchedTasks(draft)) {
    const known =
      (task.assigneeId ?? null) === null ||
      membersOf(draft.state, task.projectId).some(
        (member) => member.userId === task.assigneeId,
      );
    if (!known) {
      draft.set(changeOf("task", task.id, { ...task, assigneeId: null }));
    }
  }
}

/** Whether a task that was there before is in another project or section now. */
function hasMoved(was: Task | undefined, now: Task | undefined): boolean {
  return (
    was !== undefined &&
    now !== undefined &&
    (was.projectId !== now.projectId || was.sectionId !== now.sectionId)
  );
}

/**
 * Take sub-tasks along when a task moves to another project or section. The device that moves
 * it may not know all of them.
 */
function settleSubtasks(draft: Draft, before: WorkspaceState): void {
  const ids = draft.changes
    .filter(({ kind }) => kind === "task")
    .map((change) => change.id)
    .filter((id) => hasMoved(before.task.get(id), draft.state.task.get(id)));
  for (const id of ids) {
    const { projectId, sectionId } = draft.require("task", id);
    for (const childId of descendants(draft.state, id)) {
      const child = draft.require("task", childId);
      if (child.projectId !== projectId || child.sectionId !== sectionId) {
        draft.set(
          changeOf("task", childId, { ...child, projectId, sectionId }),
        );
      }
    }
  }
}

/**
 * Apply one command.
 * @returns The new state and the entities it changed.
 * @throws CommandError when the command is invalid against this state; the state is unchanged.
 */
export function applyCommand(state: WorkspaceState, command: Command): Applied {
  const draft = new Draft(state);
  try {
    run(draft, command);
  } catch (error: unknown) {
    // Such as the next date of a task that repeats, past the last year there is.
    throw error instanceof ValidationError
      ? new CommandError("invalid", error.message)
      : error;
  }
  settleSubtasks(draft, state);
  settleAssignees(draft);
  validateChanges(draft.state, draft.changes);
  if (inboxOf(draft.state) === undefined && inboxOf(state) !== undefined) {
    throw new CommandError("forbidden", "The Inbox cannot be removed");
  }
  return { state: draft.state, changes: draft.changes };
}
