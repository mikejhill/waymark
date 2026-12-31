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

import { NewsFinder } from "./news.ts";

/** An entry before it has a time, a place in the order, and an actor. */
export type ActivityDraft = Omit<Activity, "seq" | "at" | "actorId" | "actor">;

/** What happened to one entity, and what there is to say about it. */
type Happened = readonly [event: ActivityEvent, detail: string];

/** Finds what happened between two states of a workspace, for its history. */
export class ActivityFinder {
  /** The fields whose changes are recorded, and what people call them. */
  static readonly #fields: readonly (readonly [string, string])[] = [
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

  readonly #before: WorkspaceState;
  readonly #after: WorkspaceState;

  constructor(before: WorkspaceState, after: WorkspaceState) {
    this.#before = before;
    this.#after = after;
  }

  /** What the history records about a command someone ran. */
  find(command: Command, changes: readonly Change[]): ActivityDraft[] {
    // Trashing or restoring something takes its contents along; that is one thing a person did.
    const own =
      command.type === "delete" || command.type === "restore"
        ? changes.filter(
            ({ kind, id }) => kind === command.kind && id === command.entityId,
          )
        : changes;
    const entries = own.flatMap((change) => [
      ...this.#departures(change),
      ...this.#entriesFor(change),
    ]);
    const day = command.type === "complete" ? command.on : undefined;
    return day === undefined
      ? entries
      : entries.map((entry) =>
          entry.event === "completed" ? { ...entry, detail: day } : entry,
        );
  }

  /** Join names the way a sentence does: "date, labels, and priority". */
  static #listed(names: readonly string[]): string {
    return new Intl.ListFormat("en").format(names);
  }

  /** The names of the recorded fields that differ. */
  static #changedFields(before: object, after: object): string {
    const old = new Map<string, unknown>(Object.entries(before));
    const now = new Map<string, unknown>(Object.entries(after));
    const differs = (field: string): boolean =>
      JSON.stringify(old.get(field) ?? null) !==
      JSON.stringify(now.get(field) ?? null);
    return ActivityFinder.#listed(
      ActivityFinder.#fields
        .filter(([field]) => differs(field))
        .map(([, name]) => name),
    );
  }

  /** Where a task is, in words. */
  static #whereIs(state: WorkspaceState, task: Task): string {
    const project = state.project.get(task.projectId)?.name ?? "";
    const section = state.section.get(task.sectionId ?? "")?.name;
    return section === undefined ? project : `${project} / ${section}`;
  }

  /** Where a task moved to. Another project it came from is not named: not everyone here may know of it. */
  #moveOf(old: Task, task: Task): string | null {
    const to = ActivityFinder.#whereIs(this.#after, task);
    if (old.projectId !== task.projectId) {
      return `to ${to}`;
    }
    return old.sectionId === task.sectionId
      ? null
      : `from ${ActivityFinder.#whereIs(this.#before, old)} to ${to}`;
  }

  /** Whether something went to the trash or came back, or was archived or taken out again. */
  static #putAway(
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
  static #finished(before: Task, after: Task): ActivityEvent | null {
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
  #taskHappened(old: Task, task: Task): Happened[] {
    const ended = ActivityFinder.#finished(old, task);
    if (ended !== null) {
      // Completing a repeating task also moves its date.
      return [[ended, ""]];
    }
    const move = this.#moveOf(old, task);
    const fields = ActivityFinder.#changedFields(old, task);
    return [
      ...(move === null ? [] : [["moved", move] as const]),
      ...(fields === "" ? [] : [["changed", fields] as const]),
    ];
  }

  /** What happened to an entity that was already there. */
  #changeHappened(
    old: Task | Section | Project,
    entity: Task | Section | Project,
  ): Happened[] {
    const away = ActivityFinder.#putAway(old, entity);
    if (away !== null) {
      return [[away, ""]];
    }
    if ("title" in old && "title" in entity) {
      return this.#taskHappened(old, entity);
    }
    const fields = ActivityFinder.#changedFields(
      { ...old, parentId: null },
      { ...entity, parentId: null },
    );
    return fields === "" ? [] : [["changed", fields]];
  }

  /** What happened to a comment; reactions are not recorded. */
  static #commentHappened(
    old: Comment | undefined,
    comment: Comment,
  ): Happened[] {
    if (old === undefined) {
      return [["commented", NewsFinder.excerpt(comment)]];
    }
    const away = ActivityFinder.#putAway(old, comment);
    if (away !== null) {
      return [[away, ""]];
    }
    return old.body === comment.body
      ? []
      : [["changed", NewsFinder.excerpt(comment)]];
  }

  /** Entries about one comment, under the name of its task or project. */
  #commentEntries(comment: Comment): ActivityDraft[] {
    const projectId = new Access(this.#after).projectOf("comment", comment.id);
    const title =
      this.#after.task.get(comment.taskId ?? "")?.title ??
      this.#after.project.get(comment.projectId ?? "")?.name ??
      "";
    return projectId === null
      ? []
      : ActivityFinder.#commentHappened(
          this.#before.comment.get(comment.id),
          comment,
        ).map(([event, detail]) => ({
          event,
          kind: "comment",
          entityId: comment.id,
          projectId,
          taskId: comment.taskId,
          title,
          detail,
        }));
  }

  /** Entries about one change. */
  #entriesFor(change: Change): ActivityDraft[] {
    if (change.kind === "comment" && change.entity !== null) {
      return this.#commentEntries(change.entity);
    }
    const { kind, id, entity } = change;
    if (
      entity === null ||
      (kind !== "task" && kind !== "section" && kind !== "project")
    ) {
      return [];
    }
    const old = this.#before[kind].get(id);
    const happened: Happened[] =
      old === undefined ? [["added", ""]] : this.#changeHappened(old, entity);
    return happened.map(([event, detail]) => ({
      event,
      kind,
      entityId: id,
      projectId: new Access(this.#after).projectOf(kind, id) ?? id,
      taskId: kind === "task" ? id : null,
      title: "title" in entity ? entity.title : entity.name,
      detail,
    }));
  }

  /** For the people a task was shared with: it left their project. */
  #departures({ kind, id }: Change): ActivityDraft[] {
    const old = kind === "task" ? this.#before.task.get(id) : undefined;
    const now = this.#after.task.get(id);
    if (
      old === undefined ||
      now === undefined ||
      new Access(this.#before).spaceOf("task", id) ===
        new Access(this.#after).spaceOf("task", id) ||
      new Access(this.#before).membersOf(old.projectId).length === 0
    ) {
      return [];
    }
    const name = this.#before.project.get(old.projectId)?.name ?? "";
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
}
