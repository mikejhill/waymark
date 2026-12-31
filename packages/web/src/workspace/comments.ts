/** @file Comments on tasks and projects: reading them in order and the commands that change them. */

import type { Attachment, Comment, Reaction } from "@waymark/core";
import type {
  ActionContext,
  Command,
  CommentOwner,
  WorkspaceState,
} from "@waymark/sync";

import { AppAddress } from "../shared/app-address.ts";

/** Shows the files of a comment. */
export class Attachments {
  /** Media types shown as a picture beside the comment; the server serves only these inline. */
  static readonly #pictureTypes: ReadonlySet<string> = new Set([
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/avif",
  ]);

  /** True when an attachment can be shown as a picture. */
  static isPicture(attachment: Attachment): boolean {
    return Attachments.#pictureTypes.has(attachment.type);
  }

  /** Where a stored file is served. */
  static fileUrl(attachment: Attachment): string {
    return AppAddress.of(`/api/files/${encodeURIComponent(attachment.id)}`);
  }

  /** A file size in words, such as 2.4 MB. */
  static sizeText(bytes: number): string {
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
}

/** Finds the comments on something. */
export class CommentLists {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Live comments on a task or project, oldest first. */
  on(owner: CommentOwner): Comment[] {
    return [...this.#state.comment.values()]
      .filter(
        (comment) =>
          comment.deletedAt === null && CommentLists.#isOn(comment, owner),
      )
      .sort((a, b) =>
        a.createdAt === b.createdAt
          ? a.id.localeCompare(b.id)
          : a.createdAt.localeCompare(b.createdAt),
      );
  }

  /** How many live comments each task has. */
  counts(): ReadonlyMap<string, number> {
    const counts = new Map<string, number>();
    for (const comment of this.#state.comment.values()) {
      if (comment.deletedAt === null && comment.taskId !== null) {
        counts.set(comment.taskId, (counts.get(comment.taskId) ?? 0) + 1);
      }
    }
    return counts;
  }

  /** True when a comment belongs to the owner. */
  static #isOn(comment: Comment, owner: CommentOwner): boolean {
    return owner.kind === "task"
      ? comment.taskId === owner.id
      : comment.projectId === owner.id;
  }
}

/** Adds and takes back reactions. */
export class ReactionActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands adding the user's reaction to a comment, or taking it back. */
  toggle(comment: Comment, emoji: Reaction["emoji"]): Command[] {
    const { userId } = this.#context.state;
    const chosen = (comment.reactions ?? []).some(
      (reaction) =>
        reaction.emoji === emoji && reaction.userIds.includes(userId),
    );
    return [
      {
        id: this.#context.newId(),
        type: "react",
        commentId: comment.id,
        userId,
        emoji,
        on: !chosen,
      },
    ];
  }
}
