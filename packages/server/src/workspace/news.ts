/** @file Decides whom to tell about what someone did in a shared project. */

import {
  Mentions,
  type Comment,
  type NewsEvent,
  type Task,
} from "@waymark/core";
import { Access, type Change, type WorkspaceState } from "@waymark/sync";

/** The longest part of a comment a notification repeats. */
const EXCERPT_LENGTH = 200;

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

/** What a comment says, shortened, or the names of its files. */
export function excerpt(comment: Comment): string {
  const text =
    comment.body.trim() === ""
      ? comment.attachments.map(({ name }) => name).join(", ")
      : comment.body.trim().replaceAll(/\s+/g, " ");
  return text.length > EXCERPT_LENGTH
    ? `${text.slice(0, EXCERPT_LENGTH - 1)}…`
    : text;
}

/** True when a person follows a task: it is theirs, they gave it out, or they commented on it. */
function follows(state: WorkspaceState, task: Task, userId: string): boolean {
  return (
    task.assigneeId === userId ||
    task.assignerId === userId ||
    hasCommented(state, task.id, userId)
  );
}

/** True when a person commented on a task or project. */
function hasCommented(
  state: WorkspaceState,
  ownerId: string,
  userId: string,
): boolean {
  return [...state.comment.values()].some(
    (comment) =>
      (comment.taskId ?? comment.projectId) === ownerId &&
      comment.deletedAt === null &&
      comment.authorId === userId,
  );
}

/** What a changed task means to a person: it became theirs, or one they follow was completed. */
function taskEvent(
  state: WorkspaceState,
  before: Task | undefined,
  task: Task,
  userId: string,
): NewsEvent | null {
  if (task.assigneeId === userId && before?.assigneeId !== userId) {
    return "assigned";
  }
  const done =
    before !== undefined && task.completionCount > before.completionCount;
  return done && follows(state, task, userId) ? "completed" : null;
}

/** True when a comment mentions a person by the name their project knows them by. */
function mentions(
  state: WorkspaceState,
  comment: Comment | undefined,
  projectId: string,
  userId: string,
): boolean {
  if (comment === undefined) {
    return false;
  }
  const members = new Access(state).membersOf(projectId);
  const name = members.find((member) => member.userId === userId)?.name;
  return Mentions.find(
    comment.body,
    members.map((member) => member.name),
  ).some((mention) => mention.name === name);
}

/** What a comment means to a person: it mentions them, or is new where they follow along. */
function commentEvent(
  after: WorkspaceState,
  before: Comment | undefined,
  comment: Comment,
  projectId: string,
  userId: string,
): NewsEvent | null {
  if (
    mentions(after, comment, projectId, userId) &&
    !mentions(after, before, projectId, userId)
  ) {
    return "mentioned";
  }
  const task = after.task.get(comment.taskId ?? "");
  const following =
    task === undefined
      ? hasCommented(after, projectId, userId)
      : follows(after, task, userId);
  return before === undefined && following ? "commented" : null;
}

/** What a comment is on: its task or project, and the project whose members hear of it. */
function subjectOf(
  state: WorkspaceState,
  comment: Comment,
): (Pick<News, "taskId" | "projectId" | "title"> & { home: string }) | null {
  const task = state.task.get(comment.taskId ?? "");
  if (task !== undefined) {
    return {
      taskId: task.id,
      projectId: null,
      title: task.title,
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
function commentNews(
  before: WorkspaceState,
  after: WorkspaceState,
  comment: Comment,
  userId: string,
): News[] {
  const subject = subjectOf(after, comment);
  if (subject === null || comment.deletedAt !== null) {
    return [];
  }
  const { home, ...about } = subject;
  const previous = before.comment.get(comment.id);
  const event = commentEvent(after, previous, comment, home, userId);
  return event === null ? [] : [{ event, ...about, text: excerpt(comment) }];
}

/** What one person should be told about someone else's changes. */
export function newsFor(
  userId: string,
  before: WorkspaceState,
  after: WorkspaceState,
  changes: readonly Change[],
): News[] {
  return changes.flatMap(({ kind, id, entity }): News[] => {
    if (kind === "comment" && entity !== null) {
      return commentNews(before, after, entity, userId);
    }
    if (kind !== "task" || entity?.deletedAt !== null) {
      return [];
    }
    const event = taskEvent(after, before.task.get(id), entity, userId);
    return event === null
      ? []
      : [{ event, taskId: id, projectId: null, title: entity.title, text: "" }];
  });
}
