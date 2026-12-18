/** @file Build the commands that add, change, and remove comments. */

import type { Attachment, Comment } from "@waymark/core";

import type { Command } from "../commands.js";
import type { ActionContext } from "./actions.js";

/** What a comment is on: a task or a project. */
export type CommentOwner =
  | { readonly kind: "task"; readonly id: string }
  | { readonly kind: "project"; readonly id: string };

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
