/** @file Who may change what in a shared project. The same rules run on the server and in clients. */

import type { Comment, Member, Role, Task } from "@waymark/core";

import type { Command } from "./commands.js";
import { CommandError } from "./errors.js";
import type { Change, Entity, EntityKind, WorkspaceState } from "./state.js";

/** Roles from the least to the most able. */
const RANK: Readonly<Record<Role, number>> = {
  viewer: 0,
  commenter: 1,
  editor: 2,
  owner: 3,
};

/** Fields each member keeps for themselves, whatever the others do. */
const PERSONAL_FIELDS: Readonly<
  Partial<Record<EntityKind, readonly string[]>>
> = {
  team: ["order", "collapsed"],
  folder: ["collapsed"],
  project: ["parentId", "order", "favorite", "collapsed"],
  label: ["favorite"],
  view: ["favorite"],
  section: ["collapsed"],
  task: ["collapsed"],
};

/** The fields of an entity each member keeps for themselves. In a team, everyone sees projects in the same order. */
export function personalFields(
  kind: EntityKind,
  entity: Entity | null | undefined,
): readonly string[] {
  const teamId =
    kind === "project" && entity !== null && entity !== undefined
      ? new Map<string, unknown>(Object.entries(entity)).get("teamId")
      : null;
  return (teamId ?? null) === null
    ? (PERSONAL_FIELDS[kind] ?? [])
    : ["favorite", "collapsed"];
}

/** Everyone a space is shared with, its owner first; empty when it is not shared. */
export function membersOfSpace(state: WorkspaceState, space: string): Member[] {
  return [...state.member.values()]
    .filter((member) => member.projectId === space)
    .sort(
      (a, b) => RANK[b.role] - RANK[a.role] || a.name.localeCompare(b.name),
    );
}

/** Everyone who has a project or team; for a project in a team, the team's members. */
export function membersOf(state: WorkspaceState, id: string): Member[] {
  return membersOfSpace(state, state.project.get(id)?.teamId ?? id);
}

/** A user's role among members, or null when there are none. */
function roleAmong(members: readonly Member[], userId: string): Role | null {
  return members.length === 0
    ? null
    : (members.find((member) => member.userId === userId)?.role ?? "viewer");
}

/** A user's role in a project or team, or null when it is not shared. */
export function roleOf(
  state: WorkspaceState,
  id: string,
  userId: string,
): Role | null {
  return roleAmong(membersOf(state, id), userId);
}

/** The project a comment belongs to, directly or through its task. */
function projectOfComment(
  state: WorkspaceState,
  id: string,
): string | null | undefined {
  const comment = state.comment.get(id);
  return comment?.projectId ?? state.task.get(comment?.taskId ?? "")?.projectId;
}

/** The project an entity belongs to, or null for a personal entity or one that does not exist. */
export function projectOf(
  state: WorkspaceState,
  kind: EntityKind,
  id: string,
): string | null {
  if (kind === "project") {
    return state.project.has(id) ? id : null;
  }
  if (kind === "section" || kind === "task") {
    return state[kind].get(id)?.projectId ?? null;
  }
  return kind === "comment" ? (projectOfComment(state, id) ?? null) : null;
}

/** The team a folder, label, view, or template is in; null for other kinds and personal ones. */
function teamOf(
  state: WorkspaceState,
  kind: EntityKind,
  id: string,
): string | null {
  return kind === "folder" ||
    kind === "label" ||
    kind === "view" ||
    kind === "template"
    ? (state[kind].get(id)?.teamId ?? null)
    : null;
}

/**
 * What an entity is shared as part of: its team, or else its project. Null for a personal
 * entity or one that does not exist.
 */
export function spaceOf(
  state: WorkspaceState,
  kind: EntityKind,
  id: string,
): string | null {
  if (kind === "team") {
    return state.team.has(id) ? id : null;
  }
  const projectId = projectOf(state, kind, id);
  return projectId === null
    ? teamOf(state, kind, id)
    : (state.project.get(projectId)?.teamId ?? projectId);
}

/** True when two versions of an entity differ only in the named fields, or in when they changed. */
export function sameExcept(
  a: Entity | undefined,
  b: Entity | null,
  fields: readonly string[],
): boolean {
  if (a === undefined || b === null) {
    return false;
  }
  const ignored = new Set([...fields, "updatedAt"]);
  const right = new Map<string, unknown>(Object.entries(b));
  const left = new Map<string, unknown>(Object.entries(a));
  return [...new Set([...left.keys(), ...right.keys()])].every(
    (key) =>
      ignored.has(key) ||
      JSON.stringify(left.get(key)) === JSON.stringify(right.get(key)),
  );
}

/** Fields an editor may change where the others need the owner. */
function editorFields(change: Change, before: Entity): readonly string[] {
  const own = personalFields(change.kind, before);
  if (change.kind === "team") {
    return [...own, "name", "color"];
  }
  const details = [...own, "name", "description", "color"];
  // Only a project outside a team has a personal place; in a team, editors arrange the shelf.
  return own.includes("parentId")
    ? details
    : [...details, "order", "folderId", "archivedAt", "deletedAt"];
}

/** Whether a change needs the owner: ending a team or shared project, or taking a project out of its team. */
function needsOwner(before: Entity | undefined, change: Change): boolean {
  return (
    before !== undefined &&
    (change.kind === "project" || change.kind === "team") &&
    !sameExcept(before, change.entity, editorFields(change, before))
  );
}

/** Whether a comment may change: people change their own, and one goes to the trash with its task. */
function mayChangeComment(
  role: Role,
  before: Comment | undefined,
  change: Change,
  userId: string,
  withOwner: boolean,
): boolean {
  if (RANK[role] < RANK.commenter) {
    return false;
  }
  if (sameExcept(before, change.entity, ["reactions"])) {
    return true;
  }
  // A comment without an author was written before the project was shared, by its owner.
  const own =
    before === undefined ||
    (before.authorId === undefined
      ? role === "owner"
      : before.authorId === userId);
  if (own) {
    return true;
  }
  const onlyTrashed =
    change.entity === null || sameExcept(before, change.entity, ["deletedAt"]);
  return (
    onlyTrashed &&
    (role === "owner" || (withOwner && RANK[role] >= RANK.editor))
  );
}

/** Whether a role may make one change; `entity` is what it changes in the space, if it was there. */
function mayChange(
  role: Role,
  before: WorkspaceState,
  change: Change,
  entity: Entity | undefined,
  userId: string,
  touched: ReadonlySet<string>,
): boolean {
  if (change.kind === "comment") {
    const comment = before.comment.get(change.id);
    const owner = comment?.taskId ?? comment?.projectId ?? "";
    return mayChangeComment(role, comment, change, userId, touched.has(owner));
  }
  const own = personalFields(change.kind, entity);
  if (sameExcept(entity, change.entity, own)) {
    return true;
  }
  return RANK[role] >= RANK[needsOwner(entity, change) ? "owner" : "editor"];
}

/** Why a change was refused. */
const REFUSALS: Readonly<Record<Role, string>> = {
  viewer: "You can view what is shared here, but not change it",
  commenter: "You can comment on what is shared here, but not change it",
  editor: "Only the owner can do that",
  owner: "People can change only their own comments",
};

/**
 * Check that a user may make these changes in every shared project and team they touch.
 * Something that moves is checked against the space it leaves and the one it enters.
 * @throws CommandError when a role does not allow one of them.
 */
export function checkAccess(
  before: WorkspaceState,
  after: WorkspaceState,
  changes: readonly Change[],
  userId: string,
): void {
  if (before.member.size === 0) {
    return;
  }
  const touched = new Set(
    changes
      .filter(({ kind }) => kind === "task" || kind === "project")
      .map(({ id }) => id),
  );
  for (const change of changes) {
    const { kind, id } = change;
    const from = spaceOf(before, kind, id);
    for (const space of new Set([from, spaceOf(after, kind, id)])) {
      const role =
        space === null
          ? null
          : roleAmong(membersOfSpace(before, space), userId);
      const entity = space === from ? before[kind].get(id) : undefined;
      if (
        role !== null &&
        !mayChange(role, before, change, entity, userId, touched)
      ) {
        throw new CommandError("forbidden", REFUSALS[role]);
      }
    }
  }
}

/** A comment as its author wrote it: nobody can claim another author, or others' reactions. */
function signComment(
  state: WorkspaceState,
  value: Comment,
  userId: string,
): Comment {
  const before = state.comment.get(value.id);
  return before === undefined
    ? { ...value, authorId: userId, reactions: undefined }
    : { ...value, authorId: before.authorId, reactions: before.reactions };
}

/** Who gave a task to its assignee: the user when they change it, else whoever did before. */
function assignerFor(
  before: Task | undefined,
  assigneeId: string | null,
  userId: string,
): string | null | undefined {
  if (assigneeId === (before?.assigneeId ?? null)) {
    return before?.assignerId;
  }
  return assigneeId === null ? null : userId;
}

/** A `put` command with who wrote the comment or gave out the task. */
function signPut(
  state: WorkspaceState,
  command: Extract<Command, { type: "put" }>,
  userId: string,
): Command {
  const { target } = command;
  if (target.kind === "comment") {
    const value = signComment(state, target.value, userId);
    return { ...command, target: { kind: "comment", value } };
  }
  if (target.kind === "task") {
    const { value } = target;
    const assignerId = assignerFor(
      state.task.get(value.id),
      value.assigneeId ?? null,
      userId,
    );
    return {
      ...command,
      target: { kind: "task", value: { ...value, assignerId } },
    };
  }
  return command;
}

/** An `update` command with who gave out the task, when it does. */
function signUpdate(
  state: WorkspaceState,
  command: Extract<Command, { type: "update" }>,
  userId: string,
): Command {
  const { target } = command;
  if (target.kind !== "task") {
    return command;
  }
  const { assigneeId } = target.changes;
  const before = state.task.get(target.id);
  const assignerId =
    assigneeId === undefined
      ? undefined
      : assignerFor(before, assigneeId, userId);
  const changes = { ...target.changes, assignerId };
  return { ...command, target: { ...target, changes } };
}

/**
 * Put the user's name to what a command does: who wrote a comment, gave out a task, or
 * reacted. What the command itself says about that is never believed.
 */
export function signCommand(
  state: WorkspaceState,
  command: Command,
  userId: string,
): Command {
  switch (command.type) {
    case "put":
      return signPut(state, command, userId);
    case "update":
      return signUpdate(state, command, userId);
    case "react":
      return { ...command, userId };
    case "delete":
    case "restore":
    case "purge":
    case "complete":
    case "completeForever":
    case "uncomplete":
      return command;
  }
}
