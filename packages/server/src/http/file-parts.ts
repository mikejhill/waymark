/** @file The headers of files that are sent and served. */

import { Disposition } from "../shared/disposition.ts";
import { HttpError } from "../shared/errors.ts";

/** Reads and writes the headers of files. */
export class FileParts {
  /** Media types a browser may show in the page; every other file downloads. */
  static readonly #inlineTypes: ReadonlySet<string> = new Set([
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/avif",
  ]);

  /** Decode the percent-encoded file name header. */
  static nameIn(header: string | undefined): string {
    try {
      return decodeURIComponent(header ?? "");
    } catch {
      throw new HttpError(400, "badRequest", "Percent-encode x-file-name");
    }
  }

  /** The headers that serve a stored file safely. */
  static headersFor(
    name: string,
    type: string,
    etag: string,
  ): Record<string, string> {
    const inline = FileParts.#inlineTypes.has(type);
    return {
      "content-type": inline ? type : "application/octet-stream",
      "content-disposition": Disposition.of(
        inline ? "inline" : "attachment",
        name,
      ),
      // Asked for again each time, so that leaving a project or signing out counts at once.
      "cache-control": "private, no-cache",
      etag,
      "content-security-policy": "default-src 'none'; sandbox",
    };
  }
}
