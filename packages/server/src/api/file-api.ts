/** @file Files attached to comments, as the API hands them out. */

import { Lookup } from "@waymark/sync";

import type { FileService } from "../files/index.ts";
import { Disposition } from "../shared/disposition.ts";
import { HttpError } from "../shared/errors.ts";
import type { WorkspaceService } from "../workspace/index.ts";

/** A file as the answer to a request, in place of JSON. */
export class FileAnswer {
  /** What every file is sent as. Its comment says what it really is. */
  static readonly mediaType = "application/octet-stream";

  readonly bytes: Uint8Array;
  readonly #name: string;

  constructor(name: string, bytes: Uint8Array) {
    this.#name = name;
    this.bytes = bytes;
  }

  /** Headers that have a browser save the file, and never run it. */
  headers(): Record<string, string> {
    return {
      "content-type": FileAnswer.mediaType,
      "content-disposition": Disposition.of("attachment", this.#name),
      "content-security-policy": "default-src 'none'; sandbox",
    };
  }
}

/** Reads files. */
export class FileApi {
  readonly #workspace: WorkspaceService;
  readonly #files: FileService;

  constructor(workspace: WorkspaceService, files: FileService) {
    this.#workspace = workspace;
    this.#files = files;
  }

  /**
   * A file of a comment the user can list.
   * @throws HttpError when no such comment has the file, even if it is in their trash.
   */
  async get(userId: string, id: string): Promise<FileAnswer> {
    const listed = new Set(
      Lookup.live(this.#workspace.state(userId).comment).flatMap((comment) =>
        comment.attachments.map((attachment) => attachment.id),
      ),
    );
    if (!listed.has(id)) {
      throw new HttpError(404, "notFound", "No comment has this file");
    }
    const { file, bytes } = await this.#files.open(userId, id, listed);
    return new FileAnswer(file.name, bytes);
  }
}
