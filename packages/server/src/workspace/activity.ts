/** @file Decides what the history records about a command. */

import type {
  Activity,
  ActivityEvent,
  Comment,
  Project,
  Section,
  Task,
} from "@waymark/core";
import {
  Access,
  type Change,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { excerpt } from "./news.ts";

/** An entry before it has a time, a place in the order, and an actor. */
export type ActivityDraft = Omit<Activity, "seq" | "at" | "actorId" | "actor">;

/** What happened to one entity, and what there is to say about it. */
type Happened = readonly [event: ActivityEvent, detail: string];

/** The fields whose changes are recorded, and what people call them. */
const FIELDS: readonly (readonly [string, string])[] = [
  ["title", "title"],
  ["name", "name"],
  ["description", "description"],
  ["due", "date"],
  ["deadline", "deadline"],
  ["durationMinutes", "duration"],
  ["priority", "priority"],
  ["labels", "labels"],
  ["assigneeId", "assignee"],
  ["reminders", "reminders"],
  ["parentId", "parent task"],
  ["color", "color"],
  ["teamId", "team"],
];

/** Join names the way a sentence does: "date, labels, and priority". */
function listed(names: readonly string[]): string {
  return new Intl.ListFormat("en").format(names);
}

/** The names of the recorded fields that differ. */
function changedFields(before: object, after: object): string {
  const old = new Map<string, unknown>(Object.entries(before));
  const now = new Map<string, unknown>(Object.entries(after));
  const differs = (field: string): boolean =>
    JSON.stringify(old.get(field) ?? null) !==
    JSON.stringify(now.get(field) ?? null);
  return listed(
    FIELDS.filter(([field]) => differs(field)).map(([, name]) => name),
  );
}

/** Where a task is, in words. */
function whereIs(state: WorkspaceState, task: Task): string {
  const project = state.project.get(task.projectId)?.name ?? "";
  const section = state.section.get(task.sectionId ?? "")?.name;
  return section === undefined ? project : `${project} / ${section}`;
}

/** Where a task moved to. Another project it came from is not named: not everyone here may know of it. */
function moveOf(
  before: WorkspaceState,
  after: WorkspaceState,
  old: Task,
  task: Task,
): string | null {
  const to = whereIs(after, task);
  if (old.projectId !== task.projectId) {
    return `to ${to}`;
  }
  return old.sectionId === task.sectionId
    ? null
    : `from ${whereIs(before, old)} to ${to}`;
}

/** Whether something went to the trash or came back, or was archived or taken out again. */
function putAway(
  before: { deletedAt: string | null; archivedAt?: string | null },
  after: { deletedAt: string | null; archivedAt?: string | null },
): ActivityEvent | null {
  if (before.deletedAt !== after.deletedAt) {
    return after.deletedAt === null ? "restored" : "deleted";
  }
  const was = before.archivedAt ?? null;
  const is = after.archivedAt ?? null;
  if ((was === null) === (is === null)) {
    return null;
  }
  return is === null ? "unarchived" : "archived";
}

/** Whether a task was completed or reopened; repeating tasks stay open and only count up. */
function finished(before: Task, after: Task): ActivityEvent | null {
  if (
    after.completionCount > before.completionCount ||
    (before.completedAt === null && after.completedAt !== null)
  ) {
    return "completed";
  }
  // Undoing the completion of a repeating task lowers its count.
  return after.completionCount < before.completionCount ||
    (before.completedAt !== null && after.completedAt === null)
    ? "reopened"
    : null;
}

/** What happened to a task. */
function taskHappened(
  before: WorkspaceState,
  after: WorkspaceState,
  old: Task,
  task: Task,
): Happened[] {
  const ended = finished(old, task);
  if (ended !== null) {
    // Completing a repeating task also moves its date.
    return [[ended, ""]];
  }
  const move = moveOf(before, after, old, task);
  const fields = changedFields(old, task);
  return [
    ...(move === null ? [] : [["moved", move] as const]),
    ...(fields === "" ? [] : [["changed", fields] as const]),
  ];
}

/** What happened to an entity that was already there. */
function changeHappened(
  before: WorkspaceState,
  after: WorkspaceState,
  old: Task | Section | Project,
  entity: Task | Section | Project,
): Happened[] {
  const away = putAway(old, entity);
  if (away !== null) {
    return [[away, ""]];
  }
  if ("title" in old && "title" in entity) {
    return taskHappened(before, after, old, entity);
  }
  const fields = changedFields(
    { ...old, parentId: null },
    { ...entity, parentId: null },
  );
  return fields === "" ? [] : [["changed", fields]];
}

/** What happened to a comment; reactions are not recorded. */
function commentHappened(
  old: Comment | undefined,
  comment: Comment,
): Happened[] {
  if (old === undefined) {
    return [["commented", excerpt(comment)]];
  }
  const away = putAway(old, comment);
  if (away !== null) {
    return [[away, ""]];
  }
  return old.body === comment.body ? [] : [["changed", excerpt(comment)]];
}

/** Entries about one comment, under the name of its task or project. */
function commentEntries(
  before: WorkspaceState,
  after: WorkspaceState,
  comment: Comment,
): ActivityDraft[] {
  const projectId = new Access(after).projectOf("comment", comment.id);
  const title =
    after.task.get(comment.taskId ?? "")?.title ??
    after.project.get(comment.projectId ?? "")?.name ??
    "";
  return projectId === null
    ? []
    : commentHappened(before.comment.get(comment.id), comment).map(
        ([event, detail]) => ({
          event,
          kind: "comment",
          entityId: comment.id,
          projectId,
          taskId: comment.taskId,
          title,
          detail,
        }),
      );
}

/** Entries about one change. */
function entriesFor(
  before: WorkspaceState,
  after: WorkspaceState,
  change: Change,
): ActivityDraft[] {
  if (change.kind === "comment" && change.entity !== null) {
    return commentEntries(before, after, change.entity);
  }
  const { kind, id, entity } = change;
  if (
    entity === null ||
    (kind !== "task" && kind !== "section" && kind !== "project")
  ) {
    return [];
  }
  const old = before[kind].get(id);
  const happened: Happened[] =
    old === undefined
      ? [["added", ""]]
      : changeHappened(before, after, old, entity);
  return happened.map(([event, detail]) => ({
    event,
    kind,
    entityId: id,
    projectId: new Access(after).projectOf(kind, id) ?? id,
    taskId: kind === "task" ? id : null,
    title: "title" in entity ? entity.title : entity.name,
    detail,
  }));
}

/** For the people a task was shared with: it left their project. */
function departures(
  before: WorkspaceState,
  after: WorkspaceState,
  { kind, id }: Change,
): ActivityDraft[] {
  const old = kind === "task" ? before.task.get(id) : undefined;
  const now = after.task.get(id);
  if (
    old === undefined ||
    now === undefined ||
    new Access(before).spaceOf("task", id) ===
      new Access(after).spaceOf("task", id) ||
    new Access(before).membersOf(old.projectId).length === 0
  ) {
    return [];
  }
  const name = before.project.get(old.projectId)?.name ?? "";
  return [
    {
      event: "moved",
      kind: "task",
      entityId: id,
      projectId: old.projectId,
      taskId: id,
      title: old.title,
      detail: `out of ${name}`,
    },
  ];
}

/** What the history records about a command someone ran. */
export function activityFor(
  before: WorkspaceState,
  after: WorkspaceState,
  command: Command,
  changes: readonly Change[],
): ActivityDraft[] {
  // Trashing or restoring something takes its contents along; that is one thing a person did.
  const own =
    command.type === "delete" || command.type === "restore"
      ? changes.filter(
          ({ kind, id }) => kind === command.kind && id === command.entityId,
        )
      : changes;
  return own.flatMap((change) => [
    ...departures(before, after, change),
    ...entriesFor(before, after, change),
  ]);
}
