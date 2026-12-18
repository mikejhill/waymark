/** @file Files attached to comments: storing, reading, and clearing out unused ones. */

import { randomUUID } from "node:crypto";

import type { Attachment } from "@waymark/core";

import type { Clock } from "../shared/clock.js";
import { HttpError } from "../shared/errors.js";
import type { FileRecord, SqliteStore } from "../store/index.js";
import type { BlobStore } from "./blob-store.js";

/** The largest file one upload may carry. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** Files no comment points at are removed once they are this old. */
const UNUSED_GRACE_MS = 24 * 60 * 60 * 1000;

const MEDIA_TYPE = /^[\w.+-]+\/[\w.+-]+$/;

/** A file read back: its details and bytes. */
export interface StoredFile {
  readonly file: FileRecord;
  readonly bytes: Uint8Array;
}

/** Keeps each user's attached files. */
export class FileService {
  readonly #store: SqliteStore;
  readonly #blobs: BlobStore;
  readonly #clock: Clock;

  /**
   * Create the service.
   * @param store - Where file details are recorded.
   * @param blobs - Where the bytes are kept.
   * @param clock - The time source.
   */
  constructor(store: SqliteStore, blobs: BlobStore, clock: Clock) {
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
      type: MEDIA_TYPE.test(type)
        ? type.toLowerCase()
        : "application/octet-stream",
      size: bytes.byteLength,
      createdAt: this.#clock.now().toISOString(),
    };
    await this.#blobs.write(file.id, bytes);
    this.#store.insertFile(file);
    return { id: file.id, name: file.name, type: file.type, size: file.size };
  }

  /**
   * Read one of a user's files.
   * @throws HttpError when the user has no such file.
   */
  async open(userId: string, id: string): Promise<StoredFile> {
    const file = this.#store.findFile(userId, id);
    const bytes = file === null ? null : await this.#blobs.read(file.id);
    if (file === null || bytes === null) {
      throw new HttpError(404, "notFound", "No such file");
    }
    return { file, bytes };
  }

  /** Remove every file of a user who is being removed. */
  async removeAll(userId: string): Promise<void> {
    for (const id of this.#store.fileIds(userId)) {
      await this.#blobs.remove(id);
      this.#store.deleteFile(id);
    }
  }

  /**
   * Remove files older than a day that no comment points at; returns how many.
   * @param inUse - The file ids a user's comments point at, trashed comments included.
   */
  async removeUnused(
    inUse: (userId: string) => ReadonlySet<string>,
  ): Promise<number> {
    const cutoff = new Date(
      this.#clock.now().getTime() - UNUSED_GRACE_MS,
    ).toISOString();
    const used = new Map<string, ReadonlySet<string>>();
    let removed = 0;
    for (const file of this.#store.filesBefore(cutoff)) {
      const ids = used.get(file.userId) ?? inUse(file.userId);
      used.set(file.userId, ids);
      if (!ids.has(file.id)) {
        await this.#blobs.remove(file.id);
        this.#store.deleteFile(file.id);
        removed++;
      }
    }
    return removed;
  }
}
