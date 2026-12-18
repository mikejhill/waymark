/** @file Apply commands to a workspace state. The same code runs on the server and in clients (P3). */

import {
  advance,
  formatIsoDate,
  formatRecurrence,
  formatTime,
  parseIsoDate,
  parseTime,
  type Task,
} from "@waymark/core";

import type { Command, PutTarget, UpdateTarget } from "./commands.js";
import { membersOf } from "./access.js";
import { CommandError } from "./errors.js";
import {
  ENTITY_KINDS,
  inboxOf,
  withChange,
  type Change,
  type Entities,
  type Entity,
  type EntityKind,
  type EntityMap,
  type WorkspaceState,
} from "./state.js";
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
  for (const change of dependents(draft.state, kind, id)) {
    if (change.entity?.deletedAt === deletedAt) {
      draft.set(withDeletedAt(change, null, at));
    }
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
    parseIsoDate(today),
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
  const entity: Task = {
    ...task,
    due: { ...nextDue, text: formatRecurrence(nextDue.recurrence, nextDue) },
    completionCount: task.completionCount + 1,
    updatedAt: at,
  };
  draft.set({ kind: "task", id: task.id, entity });
}

/** Apply `complete`. */
function applyComplete(
  draft: Draft,
  taskId: string,
  at: string,
  today: string,
): void {
  const task = draft.require("task", taskId);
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
      applyComplete(draft, command.taskId, command.at, command.today);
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

/**
 * Apply one command.
 * @returns The new state and the entities it changed.
 * @throws CommandError when the command is invalid against this state; the state is unchanged.
 */
export function applyCommand(state: WorkspaceState, command: Command): Applied {
  const draft = new Draft(state);
  run(draft, command);
  settleAssignees(draft);
  validateChanges(draft.state, draft.changes);
  if (inboxOf(draft.state) === undefined && inboxOf(state) !== undefined) {
    throw new CommandError("forbidden", "The Inbox cannot be removed");
  }
  return { state: draft.state, changes: draft.changes };
}

/**
 * Commands that undo `changes`, given the state before they were applied: entities that
 * existed are put back as they were, and entities that did not exist are purged.
 */
export function inverseOf(
  before: WorkspaceState,
  changes: readonly Change[],
  newId: () => string,
): Command[] {
  const purges: Command[] = [];
  const puts: Command[] = [];
  const rank = (change: Change): number => ENTITY_KINDS.indexOf(change.kind);
  for (const change of [...changes].sort((a, b) => rank(a) - rank(b))) {
    if (change.kind === "member") {
      // Members change only through the server, never through a command.
      continue;
    }
    const previous: Entity | undefined = before[change.kind].get(change.id);
    if (previous === undefined) {
      purges.unshift({
        id: newId(),
        type: "purge",
        kind: change.kind,
        entityId: change.id,
      });
    } else {
      // The previous entity came from the same kind's map, so the pairing holds.
      puts.push({
        id: newId(),
        type: "put",
        target: { kind: change.kind, value: previous } as PutTarget,
      });
    }
  }
  return [...purges, ...puts];
}
