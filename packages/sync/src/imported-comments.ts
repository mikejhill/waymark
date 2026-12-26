/** @file Comments from an archive, with the files that came along. */

import type { Attachment, Comment } from "@waymark/core";
import { OrderKeys } from "@waymark/core";

import type { Archive } from "./archive.ts";
import type { NewIds } from "./new-ids.ts";
import { TextPieces } from "./pieces.ts";
import { MAX_COMMENT } from "./schemas.ts";

/** What importing needs from its surroundings. */
export interface ImportOptions {
  readonly newId: () => string;
  /** The stored copy of each file the archive holds, by its id in the archive. */
  readonly files: ReadonlyMap<string, Attachment>;
}

/** Turns the comments of an archive into the user's own. */
export class ImportedComments {
  readonly #userId: string;
  readonly #archive: Archive;
  readonly #ids: NewIds;
  readonly #options: ImportOptions;

  constructor(
    userId: string,
    archive: Archive,
    ids: NewIds,
    options: ImportOptions,
  ) {
    this.#userId = userId;
    this.#archive = archive;
    this.#ids = ids;
    this.#options = options;
  }

  /** Comments with the files that came along. Other people's say who wrote them. */
  comments(): Comment[] {
    const { user, entities } = this.#archive;
    const names = new Map(
      entities.member.map(({ userId, name }) => [userId, name]),
    );
    const mine = this.#userId;
    const comments = this.#ids.renewed(
      "comment",
      entities.comment,
      (comment) => {
        const { authorId } = comment;
        const others = authorId !== undefined && authorId !== user.id;
        const body = others
          ? `**${names.get(authorId) ?? "Someone else"}:** ${comment.body}`
          : comment.body;
        const attachments = comment.attachments.flatMap(
          ({ id }) => this.#options.files.get(id) ?? [],
        );
        const missing = comment.attachments.length - attachments.length;
        return {
          taskId: this.#ids.id("task", comment.taskId),
          projectId: this.#ids.id("project", comment.projectId),
          authorId: mine,
          reactions: [],
          attachments,
          body: (missing === 0
            ? body
            : `${body}\n\n(${String(missing)} attached ${missing === 1 ? "file was" : "files were"} not in the export.)`
          ).trim(),
        };
      },
    );
    return this.#fitting(comments);
  }

  /**
   * Comments in order, each going on in others right after it when the writer's name made it
   * too long, before whatever comes next.
   */
  #fitting(comments: readonly Comment[]): Comment[] {
    const last = new Map<string | null, number>();
    return [...comments]
      .sort((a, b) => OrderKeys.compare(a.createdAt, b.createdAt))
      .flatMap((comment) => {
        const owner = comment.taskId ?? comment.projectId;
        const pieces = TextPieces.split(comment.body, MAX_COMMENT);
        const start = Math.max(
          Date.parse(comment.createdAt),
          (last.get(owner) ?? 0) + 1,
        );
        if (pieces.length > 1 || last.has(owner)) {
          last.set(owner, start + pieces.length - 1);
        }
        return pieces.map((body, index) => ({
          ...comment,
          ...(index === 0
            ? {}
            : { id: this.#options.newId(), attachments: [] }),
          createdAt: new Date(start + index).toISOString(),
          body,
        }));
      });
  }
}
