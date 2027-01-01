/** @file How stored things look in the API's answers. */

import type { Comment, Label, Project, Section, Task } from "@waymark/core";
import { Access, Lookup, type WorkspaceState } from "@waymark/sync";
import type { z } from "zod";

import type { ApiSchemas } from "./schemas.ts";

/** Shows things the way the API answers with them, with the names a program would otherwise look up. */
export class ApiViews {
  readonly #state: WorkspaceState;
  /** How many comments each task has, counted when first asked for. */
  #comments: ReadonlyMap<string, number> | undefined;
  /** How many open tasks each project has, counted when first asked for. */
  #openTasks: ReadonlyMap<string, number> | undefined;

  constructor(state: WorkspaceState) {
    this.#state = state;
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
      assigneeName: this.#personNamed(task.assigneeId),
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
      authorName: this.#personNamed(comment.authorId),
      body: comment.body,
      attachments: comment.attachments.map(({ name, type, size }) => ({
        name,
        type,
        size,
      })),
      createdAt: comment.createdAt,
      updatedAt: comment.updatedAt,
    };
  }

  /** What a person is called, when they share something with the user. */
  #personNamed(userId: string | null | undefined): string | null {
    return (
      [...this.#state.member.values()].find(
        (member) => member.userId === userId,
      )?.name ?? null
    );
  }

  /** How many comments a task has. */
  #commentCount(taskId: string): number {
    this.#comments ??= ApiViews.#tally(
      Lookup.live(this.#state.comment).flatMap((comment) =>
        comment.taskId === null ? [] : [comment.taskId],
      ),
    );
    return this.#comments.get(taskId) ?? 0;
  }

  /** How many open tasks a project has, without sub-tasks, whether it is archived or not. */
  #openTaskCount(projectId: string): number {
    this.#openTasks ??= ApiViews.#tally(
      Lookup.live(this.#state.task).flatMap((task) =>
        task.completedAt === null && task.parentId === null
          ? [task.projectId]
          : [],
      ),
    );
    return this.#openTasks.get(projectId) ?? 0;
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
