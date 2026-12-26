/** @file Reads the document and the files in an upload. */

import { ValidationError, type Attachment } from "@waymark/core";
import {
  ARCHIVE_VERSION,
  Archives,
  ForeignReader,
  type Archive,
  type ForeignContext,
  type ForeignFile,
} from "@waymark/sync";

import { HttpError } from "../shared/errors.ts";

/** A file that could not be read. */
export interface UnreadFile {
  readonly name: string;
  readonly reason: string;
}

/** The files in a ZIP by name, each read when needed. */
export type Entries = ReadonlyMap<string, (maxSize: number) => Uint8Array>;

/** Reads what is in an uploaded file. */
export class ArchiveFiles {
  static readonly maxJsonBytes = 256 * 1024 * 1024;
  /** Files other apps export. */
  static readonly foreign = /\.(?:csv|tsv|json|ics)$/i;

  /** A file's name in the ZIP: its id, then a name that every system can unpack. */
  static entryName({ id, name }: Attachment): string {
    let safe = name.replace(/[<>:"/\\|?*]/g, "_");
    while (safe.endsWith(".") || safe.endsWith(" ")) {
      safe = safe.slice(0, -1);
    }
    return `files/${id}/${safe === "" ? "file" : safe}`;
  }

  /**
   * Decode the document.
   * @throws HttpError saying what is wrong with it.
   */
  static decode(bytes: Uint8Array | undefined): Archive {
    const document = ArchiveFiles.#parseDocument(bytes);
    const version = ArchiveFiles.#versionOf(document);
    if (version > ARCHIVE_VERSION) {
      throw new HttpError(
        400,
        "badRequest",
        "That export is from a newer version of Waymark. Update this server first",
      );
    }
    const parsed = Archives.schema.safeParse(document);
    if (parsed.success) {
      return parsed.data;
    }
    const [issue] = parsed.error.issues;
    throw new HttpError(
      400,
      "badRequest",
      version === 0 || issue === undefined
        ? "That file is damaged, or is not a Waymark export"
        : `The export has something wrong at ${issue.path.join(".")}: ${issue.message}`,
    );
  }

  /** Read what can be read of some files from another app, and say which could not be. */
  static readAll(
    files: Entries,
    context: ForeignContext,
  ): { readonly found: ForeignFile[]; readonly unread: UnreadFile[] } {
    const unread: UnreadFile[] = [];
    const found = [...files].flatMap(([name, read]) => {
      try {
        const text = Buffer.from(read(ArchiveFiles.maxJsonBytes)).toString(
          "utf8",
        );
        return [ForeignReader.read(name, text, context)];
      } catch (error: unknown) {
        if (!(error instanceof ValidationError || error instanceof HttpError)) {
          throw error;
        }
        unread.push({ name, reason: error.message });
        return [];
      }
    });
    const [problem] = unread;
    if (found.length === 0 && problem !== undefined) {
      throw new HttpError(400, "badRequest", problem.reason);
    }
    return { found, unread };
  }

  /** The export's document as JSON, or null when there is none. */
  static #parseDocument(bytes: Uint8Array | undefined): unknown {
    try {
      return JSON.parse(Buffer.from(bytes ?? []).toString("utf8"));
    } catch {
      return null;
    }
  }

  /** The version a document says it is, or 0 when it is not an export. */
  static #versionOf(document: unknown): number {
    return typeof document === "object" &&
      document !== null &&
      "version" in document &&
      typeof document.version === "number"
      ? document.version
      : 0;
  }
}
