/** @file Comments on tasks and projects: reading them in order and the commands that change them. */

import type { Attachment, Comment, Reaction } from "@waymark/core";
import type { Command, WorkspaceState } from "@waymark/sync";

import type { ActionContext } from "./actions.js";

/** What a comment is on: a task or a project. */
export type CommentOwner =
  | { readonly kind: "task"; readonly id: string }
  | { readonly kind: "project"; readonly id: string };

/** Media types shown as a picture beside the comment; the server serves only these inline. */
const PICTURE_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
]);

/** True when an attachment can be shown as a picture. */
export function isPicture(attachment: Attachment): boolean {
  return PICTURE_TYPES.has(attachment.type);
}

/** Where a stored file is served. */
export function fileUrl(attachment: Attachment): string {
  return `/api/files/${encodeURIComponent(attachment.id)}`;
}

/** A file size in words, such as 2.4 MB. */
export function sizeText(bytes: number): string {
  if (bytes < 1024) {
    return `${String(bytes)} B`;
  }
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit] ?? "GB"}`;
}

/** True when a comment belongs to the owner. */
function isOn(comment: Comment, owner: CommentOwner): boolean {
  return owner.kind === "task"
    ? comment.taskId === owner.id
    : comment.projectId === owner.id;
}

/** Live comments on a task or project, oldest first. */
export function commentsOn(
  state: WorkspaceState,
  owner: CommentOwner,
): Comment[] {
  return [...state.comment.values()]
    .filter((comment) => comment.deletedAt === null && isOn(comment, owner))
    .sort((a, b) =>
      a.createdAt === b.createdAt
        ? a.id.localeCompare(b.id)
        : a.createdAt.localeCompare(b.createdAt),
    );
}

/** How many live comments each task has. */
export function commentCounts(
  state: WorkspaceState,
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const comment of state.comment.values()) {
    if (comment.deletedAt === null && comment.taskId !== null) {
      counts.set(comment.taskId, (counts.get(comment.taskId) ?? 0) + 1);
    }
  }
  return counts;
}

/** Commands adding a comment; nothing when it has neither text nor files. */
export function addComment(
  context: ActionContext,
  owner: CommentOwner,
  body: string,
  attachments: readonly Attachment[],
): Command[] {
  const text = body.trim();
  if (text === "" && attachments.length === 0) {
    return [];
  }
  const at = context.now.toISOString();
  const value: Comment = {
    id: context.newId(),
    createdAt: at,
    updatedAt: at,
    deletedAt: null,
    taskId: owner.kind === "task" ? owner.id : null,
    projectId: owner.kind === "project" ? owner.id : null,
    body: text,
    attachments,
  };
  return [
    {
      id: context.newId(),
      type: "put",
      target: { kind: "comment", value },
    },
  ];
}

/** Commands changing a comment's text; nothing when unchanged, or when it would leave the comment empty. */
export function editComment(
  context: ActionContext,
  comment: Comment,
  body: string,
): Command[] {
  const text = body.trim();
  if (
    text === comment.body ||
    (text === "" && comment.attachments.length === 0)
  ) {
    return [];
  }
  return [
    {
      id: context.newId(),
      type: "update",
      at: context.now.toISOString(),
      target: { kind: "comment", id: comment.id, changes: { body: text } },
    },
  ];
}

/** Commands removing a comment; undo puts it back, and the trash empties after 30 days. */
export function removeComment(
  context: ActionContext,
  comment: Comment,
): Command[] {
  return [
    {
      id: context.newId(),
      type: "delete",
      at: context.now.toISOString(),
      kind: "comment",
      entityId: comment.id,
    },
  ];
}

/** Commands adding the user's reaction to a comment, or taking it back. */
export function toggleReaction(
  context: ActionContext,
  comment: Comment,
  emoji: Reaction["emoji"],
): Command[] {
  const { userId } = context.state;
  const chosen = (comment.reactions ?? []).some(
    (reaction) => reaction.emoji === emoji && reaction.userIds.includes(userId),
  );
  return [
    {
      id: context.newId(),
      type: "react",
      commentId: comment.id,
      userId,
      emoji,
      on: !chosen,
    },
  ];
}
