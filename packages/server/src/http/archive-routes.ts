/** @file The routes that export and import a workspace. */

import type { ArchiveService } from "../archive/index.ts";
import { FileParts } from "./file-parts.ts";
import { EXPORT_PATH, IMPORT_PATH } from "./paths.ts";
import type { App } from "./request.ts";

/** The routes that export and import a workspace. */
export class ArchiveRoutes {
  readonly #app: App;
  readonly #archive: ArchiveService;

  constructor(app: App, archive: ArchiveService) {
    this.#app = app;
    this.#archive = archive;
  }

  /** Add the routes that take everything out of an account, and add it to one. */
  add(): void {
    this.#app.get(EXPORT_PATH, (context) =>
      context.body(
        ArchiveRoutes.#streamOf(this.#archive.export(context.get("user").id)),
        200,
        {
          "content-type": "application/zip",
          "content-disposition": 'attachment; filename="waymark-export.zip"',
          "cache-control": "no-store",
        },
      ),
    );

    this.#app.post(IMPORT_PATH, async (context) => {
      const bytes = new Uint8Array(await context.req.arrayBuffer());
      // Without a name it is taken for an export.
      const name = FileParts.nameIn(context.req.header("x-file-name"));
      return context.json(
        await this.#archive.import(context.get("user").id, name, bytes),
      );
    });
  }

  /** A response body that asks for the next piece only when the last one is on its way. */
  static #streamOf(pieces: AsyncGenerator<Uint8Array>): ReadableStream {
    return new ReadableStream<Uint8Array>({
      async pull(controller) {
        const next = await pieces.next();
        if (next.done === true) {
          controller.close();
        } else {
          controller.enqueue(next.value);
        }
      },
      async cancel() {
        await pieces.return(undefined);
      },
    });
  }
}
