/** @file Decides whom to tell about what someone did in a shared project. */

import {
  InlineText,
  Mentions,
  type Comment,
  type NewsEvent,
  type Task,
} from "@waymark/core";
import { Access, type Change, type WorkspaceState } from "@waymark/sync";

/** Something to tell one person. */
export interface News {
  readonly event: NewsEvent;
  readonly taskId: string | null;
  readonly projectId: string | null;
  /** The team, when someone was added to one. */
  readonly teamId?: string | undefined;
  /** The task's title, or the project's or team's name. */
  readonly title: string;
  readonly text: string;
}

/** Finds what of others' changes is news to someone. */
export class NewsFinder {
  /** The longest part of a comment a notification repeats. */
  static readonly #excerptLength = 200;

  readonly #userId: string;

  constructor(userId: string) {
    this.#userId = userId;
  }

  /** What a comment says, shortened, or the names of its files. */
  static excerpt(comment: Comment): string {
    const text =
      comment.body.trim() === ""
        ? comment.attachments.map(({ name }) => name).join(", ")
        : comment.body.trim().replaceAll(/\s+/g, " ");
    return text.length > NewsFinder.#excerptLength
      ? `${text.slice(0, NewsFinder.#excerptLength - 1)}…`
      : text;
  }

  /** What one person should be told about someone else's changes. */
  find(
    before: WorkspaceState,
    after: WorkspaceState,
    changes: readonly Change[],
  ): News[] {
    return changes.flatMap(({ kind, id, entity }): News[] => {
      if (kind === "comment" && entity !== null) {
        return this.#commentNews(before, after, entity);
      }
      if (kind !== "task" || entity?.deletedAt !== null) {
        return [];
      }
      const event = this.#taskEvent(after, before.task.get(id), entity);
      return event === null
        ? []
        : [
            {
              event,
              taskId: id,
              projectId: null,
              title: InlineText.plain(entity.title),
              text: "",
            },
          ];
    });
  }

  /** True when a person follows a task: it is theirs, they gave it out, or they commented on it. */
  #follows(state: WorkspaceState, task: Task): boolean {
    return (
      task.assigneeId === this.#userId ||
      task.assignerId === this.#userId ||
      this.#hasCommented(state, task.id)
    );
  }

  /** True when a person commented on a task or project. */
  #hasCommented(state: WorkspaceState, ownerId: string): boolean {
    return [...state.comment.values()].some(
      (comment) =>
        (comment.taskId ?? comment.projectId) === ownerId &&
        comment.deletedAt === null &&
        comment.authorId === this.#userId,
    );
  }

  /** What a changed task means to a person: it became theirs, or one they follow was completed. */
  #taskEvent(
    state: WorkspaceState,
    before: Task | undefined,
    task: Task,
  ): NewsEvent | null {
    if (
      task.assigneeId === this.#userId &&
      before?.assigneeId !== this.#userId
    ) {
      return "assigned";
    }
    const done =
      before !== undefined && task.completionCount > before.completionCount;
    return done && this.#follows(state, task) ? "completed" : null;
  }

  /** True when a comment mentions a person by the name their project knows them by. */
  #mentions(
    state: WorkspaceState,
    comment: Comment | undefined,
    projectId: string,
  ): boolean {
    if (comment === undefined) {
      return false;
    }
    const members = new Access(state).membersOf(projectId);
    const name = members.find((member) => member.userId === this.#userId)?.name;
    return Mentions.find(
      comment.body,
      members.map((member) => member.name),
    ).some((mention) => mention.name === name);
  }

  /** What a comment means to a person: it mentions them, or is new where they follow along. */
  #commentEvent(
    after: WorkspaceState,
    before: Comment | undefined,
    comment: Comment,
    projectId: string,
  ): NewsEvent | null {
    if (
      this.#mentions(after, comment, projectId) &&
      !this.#mentions(after, before, projectId)
    ) {
      return "mentioned";
    }
    const task = after.task.get(comment.taskId ?? "");
    const following =
      task === undefined
        ? this.#hasCommented(after, projectId)
        : this.#follows(after, task);
    return before === undefined && following ? "commented" : null;
  }

  /** What a comment is on: its task or project, and the project whose members hear of it. */
  static #subjectOf(
    state: WorkspaceState,
    comment: Comment,
  ): (Pick<News, "taskId" | "projectId" | "title"> & { home: string }) | null {
    const task = state.task.get(comment.taskId ?? "");
    if (task !== undefined) {
      return {
        taskId: task.id,
        projectId: null,
        title: InlineText.plain(task.title),
        home: task.projectId,
      };
    }
    const project = state.project.get(comment.projectId ?? "");
    return project === undefined
      ? null
      : {
          taskId: null,
          projectId: project.id,
          title: project.name,
          home: project.id,
        };
  }

  /** News about one comment. */
  #commentNews(
    before: WorkspaceState,
    after: WorkspaceState,
    comment: Comment,
  ): News[] {
    const subject = NewsFinder.#subjectOf(after, comment);
    if (subject === null || comment.deletedAt !== null) {
      return [];
    }
    const { home, ...about } = subject;
    const previous = before.comment.get(comment.id);
    const event = this.#commentEvent(after, previous, comment, home);
    return event === null
      ? []
      : [{ event, ...about, text: NewsFinder.excerpt(comment) }];
  }
}
