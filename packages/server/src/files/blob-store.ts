/** @file Where file bytes live: a folder on disk, or memory for tests. */

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/** Keeps file bytes by id. */
export interface BlobStore {
  /** Store bytes under an id. */
  write(id: string, bytes: Uint8Array): Promise<void>;
  /** Read bytes, or null when none are stored. */
  read(id: string): Promise<Uint8Array | null>;
  /** Remove bytes; removing a missing id does nothing. */
  remove(id: string): Promise<void>;
}

/** Bytes in a folder, one file per id. */
export class DiskBlobs implements BlobStore {
  readonly #dir: string;

  /**
   * Keep bytes in `dir`, which is created on first write.
   * @param dir - The folder, usually `files` in the data folder.
   */
  constructor(dir: string) {
    this.#dir = dir;
  }

  /** Store bytes under an id. */
  async write(id: string, bytes: Uint8Array): Promise<void> {
    await mkdir(this.#dir, { recursive: true });
    await writeFile(this.#path(id), bytes);
  }

  /** Read bytes, or null when none are stored. */
  async read(id: string): Promise<Uint8Array | null> {
    try {
      return await readFile(this.#path(id));
    } catch (error: unknown) {
      if (
        error instanceof Error &&
        "code" in error &&
        error.code === "ENOENT"
      ) {
        return null;
      }
      throw error;
    }
  }

  /** Remove bytes; removing a missing id does nothing. */
  async remove(id: string): Promise<void> {
    await rm(this.#path(id), { force: true });
  }

  /**
   * The path for an id.
   * @throws Error when it is not an id the server makes, which could name a file elsewhere.
   */
  #path(id: string): string {
    if (!/^[\w-]{1,64}$/.test(id)) {
      throw new Error("Not a file id");
    }
    return path.join(this.#dir, id);
  }
}

/** Bytes in memory. */
export class MemoryBlobs implements BlobStore {
  readonly #blobs = new Map<string, Uint8Array>();

  /** Store bytes under an id. */
  write(id: string, bytes: Uint8Array): Promise<void> {
    this.#blobs.set(id, bytes);
    return Promise.resolve();
  }

  /** Read bytes, or null when none are stored. */
  read(id: string): Promise<Uint8Array | null> {
    return Promise.resolve(this.#blobs.get(id) ?? null);
  }

  /** Remove bytes; removing a missing id does nothing. */
  remove(id: string): Promise<void> {
    this.#blobs.delete(id);
    return Promise.resolve();
  }
}
