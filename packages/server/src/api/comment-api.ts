/** @file Comments, as the API offers them. */

import { CommentActions, Lookup } from "@waymark/sync";
import type { z } from "zod";

import type { WorkspaceService } from "../workspace/index.ts";
import type { Edits } from "./edits.ts";
import type { FileApi } from "./file-api.ts";
import { Finder } from "./finder.ts";
import { Pages } from "./pages.ts";
import type { ApiSchemas, Page } from "./schemas.ts";
import { ApiViews } from "./views.ts";

/** Lists, adds, and changes comments. */
export class CommentApi {
  readonly #workspace: WorkspaceService;
  readonly #edits: Edits;
  readonly #files: FileApi;
  readonly #nameOf: (userId: string) => string | null;

  constructor(
    workspace: WorkspaceService,
    edits: Edits,
    files: FileApi,
    nameOf: (userId: string) => string | null,
  ) {
    this.#nameOf = nameOf;
    this.#workspace = workspace;
    this.#edits = edits;
    this.#files = files;
  }

  /** Comments, on one task or project or all. */
  list(
    userId: string,
    filter: z.output<typeof ApiSchemas.commentFilter>,
  ): Page<object> {
    const state = this.#workspace.state(userId);
    const views = new ApiViews(state, this.#nameOf(userId));
    return Pages.of(
      Lookup.live(state.comment).filter(
        ({ taskId, projectId }) =>
          (filter.taskId === undefined || taskId === filter.taskId) &&
          (filter.projectId === undefined || projectId === filter.projectId),
      ),
      filter,
      (comment) => views.comment(comment),
    );
  }

  /** Add a comment to a task or a project. */
  add(userId: string, input: z.output<typeof ApiSchemas.newComment>): object {
    const { taskId, projectId, body = "", attachmentIds = [] } = input;
    const attachments = this.#files.toAttach(userId, attachmentIds);
    const comment = this.#edits.create(userId, "comment", (context) => {
      const kind = taskId === undefined ? "project" : "task";
      const { id } = new Finder(context.state).find(
        kind,
        taskId ?? projectId ?? "",
      );
      return new CommentActions(context).add({ kind, id }, body, attachments);
    });
    return new ApiViews(
      this.#workspace.state(userId),
      this.#nameOf(userId),
    ).comment(comment);
  }

  /** Change a comment's text. */
  edit(userId: string, id: string, body: string): object {
    const state = this.#edits.act(userId, (context) =>
      new CommentActions(context).edit(
        new Finder(context.state).find("comment", id),
        body,
      ),
    );
    return new ApiViews(state, this.#nameOf(userId)).comment(
      new Finder(state).find("comment", id),
    );
  }
}
