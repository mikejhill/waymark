/** @file Build the commands that add, change, and remove comments. */

import type { Attachment, Comment } from "@waymark/core";

import type { Command } from "../commands.ts";
import type { ActionContext } from "./action-context.ts";

/** What a comment is on: a task or a project. */
export type CommentOwner =
  | { readonly kind: "task"; readonly id: string }
  | { readonly kind: "project"; readonly id: string };

/** Makes the commands that change comments. */
export class CommentActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands adding a comment; nothing when it has neither text nor files. */
  add(
    owner: CommentOwner,
    body: string,
    attachments: readonly Attachment[],
  ): Command[] {
    const text = body.trim();
    if (text === "" && attachments.length === 0) {
      return [];
    }
    const at = this.#context.now.toISOString();
    const value: Comment = {
      id: this.#context.newId(),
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
        id: this.#context.newId(),
        type: "put",
        target: { kind: "comment", value },
      },
    ];
  }

  /** Commands changing a comment's text; nothing when unchanged, or when it would leave the comment empty. */
  edit(comment: Comment, body: string): Command[] {
    const text = body.trim();
    if (
      text === comment.body ||
      (text === "" && comment.attachments.length === 0)
    ) {
      return [];
    }
    return [
      {
        id: this.#context.newId(),
        type: "update",
        at: this.#context.now.toISOString(),
        target: { kind: "comment", id: comment.id, changes: { body: text } },
      },
    ];
  }

  /** Commands removing a comment; undo puts it back, and the trash empties after 30 days. */
  remove(comment: Comment): Command[] {
    return [
      {
        id: this.#context.newId(),
        type: "delete",
        at: this.#context.now.toISOString(),
        kind: "comment",
        entityId: comment.id,
      },
    ];
  }
}
