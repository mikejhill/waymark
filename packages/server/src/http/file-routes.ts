/** @file The routes for files attached to comments. */

import type { FileService } from "../files/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import { FileParts } from "./file-parts.ts";
import { FILES_PATH } from "./paths.ts";
import type { App } from "./request.ts";

/** What `FileRoutes` works with. */
export interface FileRoutesDependencies {
  readonly app: App;
  readonly files: FileService;
  readonly workspace: WorkspaceService;
}

/** The routes that take and give files. */
export class FileRoutes {
  readonly #app: App;
  readonly #files: FileService;
  readonly #workspace: WorkspaceService;

  constructor({ app, files, workspace }: FileRoutesDependencies) {
    this.#app = app;
    this.#files = files;
    this.#workspace = workspace;
  }

  /** Take in files, and hand them out. */
  add(): void {
    this.#app.post(FILES_PATH, async (context) => {
      const bytes = new Uint8Array(await context.req.arrayBuffer());
      const attachment = await this.#files.save(
        context.get("user").id,
        FileParts.nameIn(context.req.header("x-file-name")),
        context.req.header("content-type") ?? "",
        bytes,
      );
      return context.json({ attachment });
    });

    this.#app.get(`${FILES_PATH}/:id`, async (context) => {
      const { file, bytes } = await this.#files.open(
        context.get("user").id,
        context.req.param("id"),
        this.#workspace.attachments.idsOf(context.get("user").id),
      );
      // A stored file never changes, so its id says which version it is.
      const etag = `"${file.id}"`;
      const headers = FileParts.headersFor(file.name, file.type, etag);
      return context.req.header("if-none-match") === etag
        ? context.body(null, 304, headers)
        : context.body(new Uint8Array(bytes), 200, headers);
    });
  }
}
