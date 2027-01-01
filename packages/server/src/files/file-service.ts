/** @file Files attached to comments: storing, reading, and clearing out unused ones. */

import { randomUUID } from "node:crypto";

import type { Attachment } from "@waymark/core";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { FileRecord, SqliteStore } from "../store/index.ts";
import type { BlobStore } from "./blob-store.ts";

/** The largest file one upload may carry. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** A file read back: its details and bytes. */
export interface StoredFile {
  readonly file: FileRecord;
  readonly bytes: Uint8Array;
}

/** What `FileService` works with. */
export interface FileServiceDependencies {
  /** Where file details are recorded. */
  readonly store: SqliteStore;
  /** Where the bytes are kept. */
  readonly blobs: BlobStore;
  /** The time source. */
  readonly clock: Clock;
}

/** Keeps each user's attached files. */
export class FileService {
  /** Files no comment points at are removed once they are this old. */
  static readonly #unusedGraceMs = 24 * 60 * 60 * 1000;
  // No longer than a comment can hold.
  static readonly #mediaType = /^(?=.{1,255}$)[\w.+-]+\/[\w.+-]+$/;

  readonly #store: SqliteStore;
  readonly #blobs: BlobStore;
  readonly #clock: Clock;

  constructor({ store, blobs, clock }: FileServiceDependencies) {
    this.#store = store;
    this.#blobs = blobs;
    this.#clock = clock;
  }

  /**
   * Store a file for a user.
   * @throws HttpError when the file is empty, too large, or has no name.
   */
  async save(
    userId: string,
    name: string,
    type: string,
    bytes: Uint8Array,
  ): Promise<Attachment> {
    const cleanName = Array.from(name)
      .filter((ch) => ch.charCodeAt(0) >= 32 && ch !== "/" && ch !== "\\")
      .join("")
      .trim()
      .slice(0, 255);
    if (cleanName === "") {
      throw new HttpError(400, "badRequest", "Name the file in x-file-name");
    }
    if (bytes.byteLength === 0 || bytes.byteLength > MAX_FILE_BYTES) {
      throw new HttpError(
        400,
        "badRequest",
        "Attach a file between 1 byte and 25 MB",
      );
    }
    const file: FileRecord = {
      id: randomUUID(),
      userId,
      name: cleanName,
      type: FileService.#mediaType.test(type)
        ? type.toLowerCase()
        : "application/octet-stream",
      size: bytes.byteLength,
      createdAt: this.#clock.now().toISOString(),
    };
    await this.#blobs.write(file.id, bytes);
    this.#store.files.insert(file);
    return { id: file.id, name: file.name, type: file.type, size: file.size };
  }

  /**
   * Read a file the user stored, or one that `visible`, the files of the comments they can see, has.
   * @throws HttpError when the user has no such file.
   */
  async open(
    userId: string,
    id: string,
    visible: ReadonlySet<string> = new Set(),
  ): Promise<StoredFile> {
    const file = this.#store.files.find(id);
    const allowed = file?.userId === userId || visible.has(id);
    const bytes =
      file === null || !allowed ? null : await this.#blobs.read(file.id);
    if (file === null || bytes === null) {
      throw new HttpError(404, "notFound", "No such file");
    }
    return { file, bytes };
  }

  /** What a comment says about a file, under the same rule as `open`, or null when the user has no such file. */
  describe(
    userId: string,
    id: string,
    visible: ReadonlySet<string>,
  ): Attachment | null {
    const file = this.#store.files.find(id);
    return file !== null && (file.userId === userId || visible.has(id))
      ? { id: file.id, name: file.name, type: file.type, size: file.size }
      : null;
  }

  /** A file's bytes under the same rule as `open`, or null when the user has no such file. */
  async bytes(
    userId: string,
    id: string,
    visible: ReadonlySet<string>,
  ): Promise<Uint8Array | null> {
    const file = this.#store.files.find(id);
    const allowed = file?.userId === userId || visible.has(id);
    // Only files the server stored are read: an id in a comment is whatever was sent.
    return file !== null && allowed ? this.#blobs.read(file.id) : null;
  }

  /**
   * Remove the files of a user who is being removed. Those `inUse`, in other people's comments,
   * pass to `heirId`.
   */
  async removeAll(
    userId: string,
    inUse: ReadonlySet<string>,
    heirId: string,
  ): Promise<void> {
    for (const id of this.#store.files.ids(userId)) {
      if (inUse.has(id)) {
        this.#store.files.setUser(id, heirId);
      } else {
        await this.#blobs.remove(id);
        this.#store.files.delete(id);
      }
    }
  }

  /** Remove files just stored, whose comment could not be kept. */
  async discard(files: readonly Attachment[]): Promise<void> {
    for (const { id } of files) {
      this.#store.files.delete(id);
      await this.#blobs.remove(id);
    }
  }

  /**
   * Remove files older than a day that no comment points at; returns how many.
   * @param inUse - The file ids anyone's comments point at, trashed comments included.
   */
  async removeUnused(inUse: ReadonlySet<string>): Promise<number> {
    const cutoff = new Date(
      this.#clock.now().getTime() - FileService.#unusedGraceMs,
    ).toISOString();
    const unused = this.#store.files
      .before(cutoff)
      .filter((file) => !inUse.has(file.id));
    // All records go before the first wait, so no comment can point at a file on its way out.
    for (const file of unused) {
      this.#store.files.delete(file.id);
    }
    for (const file of unused) {
      await this.#blobs.remove(file.id);
    }
    return unused.length;
  }
}
