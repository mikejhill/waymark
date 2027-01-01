/** @file How stored things look in the API's answers. */

import type { Comment, Label, Project, Section, Task } from "@waymark/core";
import { Access, Lookup, type WorkspaceState } from "@waymark/sync";
import type { z } from "zod";

import type { ApiSchemas } from "./schemas.ts";

/** Shows things the way the API answers with them, with the names a program would otherwise look up. */
export class ApiViews {
  /** How many comments each task has. A change makes a new map, so each map is counted once. */
  static readonly #commentTallies = new WeakMap<
    WorkspaceState["comment"],
    ReadonlyMap<string, number>
  >();

  /** How many open tasks each project has, counted once for each map too. */
  static readonly #openTallies = new WeakMap<
    WorkspaceState["task"],
    ReadonlyMap<string, number>
  >();

  readonly #state: WorkspaceState;
  readonly #ownName: string | null;

  /**
   * Views of what one user can see.
   * @param state what the user can see.
   * @param ownName what the user is called, where the state does not say it because nothing is shared.
   */
  constructor(state: WorkspaceState, ownName: string | null = null) {
    this.#state = state;
    this.#ownName = ownName;
  }

  /** A task as the API sends it. */
  task(task: Task): z.input<typeof ApiSchemas.taskOutput> {
    return {
      id: task.id,
      title: task.title,
      description: task.description,
      projectId: task.projectId,
      projectName: this.#state.project.get(task.projectId)?.name ?? "",
      sectionId: task.sectionId,
      sectionName:
        task.sectionId === null
          ? null
          : (this.#state.section.get(task.sectionId)?.name ?? null),
      parentId: task.parentId,
      priority: task.priority,
      labels: [...task.labels],
      assigneeId: task.assigneeId ?? null,
      assigneeName: this.#personNamed(task.assigneeId, task.projectId),
      commentCount: this.#commentCount(task.id),
      due:
        task.due === null
          ? null
          : {
              date: task.due.date,
              time: task.due.time,
              repeats: task.due.recurrence !== null,
              text: task.due.text,
            },
      deadline: task.deadline,
      durationMinutes: task.durationMinutes,
      completedAt: task.completedAt,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    };
  }

  /** A project as the API sends it. */
  project(project: Project): z.input<typeof ApiSchemas.projectOutput> {
    return {
      id: project.id,
      name: project.name,
      description: project.description,
      color: project.color,
      parentId: project.parentId,
      teamId: project.teamId ?? null,
      isInbox: project.isInbox,
      favorite: project.favorite,
      archived: project.archivedAt !== null,
      openTasks: this.#openTaskCount(project.id),
      members: new Access(this.#state)
        .membersOf(project.id)
        .map(({ userId, name }) => ({ id: userId, name })),
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    };
  }

  /** A section as the API sends it. */
  static section(section: Section): z.input<typeof ApiSchemas.sectionOutput> {
    const { id, projectId, name, createdAt, updatedAt } = section;
    return { id, projectId, name, createdAt, updatedAt };
  }

  /** A label as the API sends it. */
  static label(label: Label): z.input<typeof ApiSchemas.labelOutput> {
    const { id, name, color, favorite } = label;
    return { id, name, color, teamId: label.teamId ?? null, favorite };
  }

  /** A comment as the API sends it. */
  comment(comment: Comment): z.input<typeof ApiSchemas.commentOutput> {
    return {
      id: comment.id,
      taskId: comment.taskId,
      projectId: comment.projectId,
      authorId: comment.authorId ?? null,
      authorName: this.#personNamed(
        comment.authorId,
        comment.projectId ??
          this.#state.task.get(comment.taskId ?? "")?.projectId,
      ),
      body: comment.body,
      attachments: comment.attachments.map(({ id, name, type, size }) => ({
        id,
        name,
        type,
        size,
      })),
      createdAt: comment.createdAt,
      updatedAt: comment.updatedAt,
    };
  }

  /** What a person in a project is called; null for someone who is not in it, as the app does not name them either. */
  #personNamed(
    userId: string | null | undefined,
    projectId: string | undefined,
  ): string | null {
    if (userId === null || userId === undefined || projectId === undefined) {
      return null;
    }
    return (
      new Access(this.#state)
        .membersOf(projectId)
        .find((member) => member.userId === userId)?.name ??
      (userId === this.#state.userId ? this.#ownName : null)
    );
  }

  /** How many comments a task has. */
  #commentCount(taskId: string): number {
    const comments = this.#state.comment;
    const counts =
      ApiViews.#commentTallies.get(comments) ??
      ApiViews.#tally(
        Lookup.live(comments).flatMap((comment) =>
          comment.taskId === null ? [] : [comment.taskId],
        ),
      );
    ApiViews.#commentTallies.set(comments, counts);
    return counts.get(taskId) ?? 0;
  }

  /** How many open tasks a project has, without sub-tasks; an archived one has none, as in a list of open tasks. */
  #openTaskCount(projectId: string): number {
    const { task, project } = this.#state;
    let counts = ApiViews.#openTallies.get(task);
    if (counts === undefined) {
      counts = ApiViews.#tally(
        Lookup.live(task).flatMap(({ completedAt, parentId, projectId: id }) =>
          completedAt === null && parentId === null ? [id] : [],
        ),
      );
      ApiViews.#openTallies.set(task, counts);
    }
    return project.get(projectId)?.archivedAt === null
      ? (counts.get(projectId) ?? 0)
      : 0;
  }

  /** How often each id occurs. */
  static #tally(ids: readonly string[]): ReadonlyMap<string, number> {
    const counts = new Map<string, number>();
    for (const id of ids) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return counts;
  }
}
