/** @file Exports everything in an account as one ZIP, and adds such a file to an account. */

import { randomUUID } from "node:crypto";

import type { Attachment } from "@waymark/core";
import {
  AccountSettings,
  ARCHIVE_VERSION,
  ArchiveBuilder,
  Archives,
  CommandError,
  Importer,
  ReadingContexts,
  type Archive,
} from "@waymark/sync";

import { MAX_FILE_BYTES, type FileService } from "../files/index.ts";
import type { HistoryService } from "../history/index.ts";
import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { SqliteStore } from "../store/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import {
  ArchiveFiles,
  type Entries,
  type UnreadFile,
} from "./archive-files.ts";
import { ZipReader, ZipWriter, type ZipEntry } from "./zip.ts";

/** The largest export that can be read back. */
export const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;

/** How much an import added. */
export interface ImportSummary {
  readonly projects: number;
  readonly tasks: number;
  readonly comments: number;
  readonly files: number;
  /** Lines and items that could not be read, or that belong to nothing in the file. */
  readonly skipped: number;
  /** Files in a ZIP that could not be read, with the reason. */
  readonly unread: readonly UnreadFile[];
}

/** What an upload adds, whichever app it came from. */
interface Incoming {
  readonly archive: Archive;
  /** Where the files that comments point at are. */
  readonly entries: Entries;
  readonly skipped: number;
  readonly unread: readonly UnreadFile[];
}

/** What `ArchiveService` works with. */
export interface ArchiveServiceDependencies {
  readonly store: SqliteStore;
  readonly workspace: WorkspaceService;
  readonly files: FileService;
  readonly history: HistoryService;
  readonly clock: Clock;
}

/** Writes and reads exports. */
export class ArchiveService {
  static readonly #jsonName = "waymark.json";

  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #files: FileService;
  readonly #history: HistoryService;
  readonly #clock: Clock;

  constructor({
    store,
    workspace,
    files,
    history,
    clock,
  }: ArchiveServiceDependencies) {
    this.#store = store;
    this.#workspace = workspace;
    this.#files = files;
    this.#history = history;
    this.#clock = clock;
  }

  /** Everything a user has, as a ZIP, piece by piece. */
  export(userId: string): AsyncGenerator<Uint8Array> {
    return ZipWriter.write(this.#entries(userId), this.#clock.now());
  }

  /** The files in a user's export: the document, then whatever comments point at. */
  async *#entries(userId: string): AsyncGenerator<ZipEntry> {
    const archive: Archive = {
      format: "waymark",
      version: ARCHIVE_VERSION,
      exportedAt: this.#clock.now().toISOString(),
      user: {
        id: userId,
        name: this.#store.users.find({ id: userId })?.name ?? "",
      },
      entities: Archives.entitiesOf(this.#workspace.state(userId)),
      completions: [...this.#history.completions(userId)],
      history: this.#history.all(userId),
    };
    yield {
      name: ArchiveService.#jsonName,
      bytes: Buffer.from(JSON.stringify(archive, null, 2)),
    };
    const visible = this.#workspace.attachments.idsOf(userId);
    const attachments = new Map(
      archive.entities.comment
        .flatMap((comment) => comment.attachments)
        .map((attachment) => [attachment.id, attachment]),
    );
    for (const attachment of attachments.values()) {
      const bytes = await this.#files.bytes(userId, attachment.id, visible);
      // A file that is gone stays listed in its comment, and importing says so.
      if (bytes !== null) {
        yield { name: ArchiveFiles.entryName(attachment), bytes };
      }
    }
  }

  /**
   * Add everything in an export, or a file from another app, to an account. Nothing that is
   * there changes.
   * @param userId - Whose account it is.
   * @param name - The file's name.
   * @param bytes - The file.
   * @throws HttpError when the file cannot be read, and then nothing is added.
   */
  async import(
    userId: string,
    name: string,
    bytes: Uint8Array,
  ): Promise<ImportSummary> {
    const { archive, entries, skipped, unread } = this.#read(
      userId,
      name,
      bytes,
    );
    const files = await this.#storeFiles(userId, archive, entries);
    try {
      return this.#workspace.transactions.run(() => {
        const added = this.#add(userId, archive, files);
        return { ...added, skipped: skipped + added.skipped, unread };
      });
    } catch (error: unknown) {
      // Files already stored are cleared out later, as no comment points at them.
      throw error instanceof CommandError
        ? new HttpError(400, "badRequest", error.message)
        : error;
    }
  }

  /** Read an upload: an export, a file from another app, or a ZIP of those. */
  #read(userId: string, name: string, bytes: Uint8Array): Incoming {
    if (ArchiveFiles.foreign.test(name)) {
      return this.#foreign(userId, new Map([[name, () => bytes]]));
    }
    const entries = ZipReader.read(bytes);
    const foreign = new Map(
      [...entries].filter(
        // macOS puts a hidden file next to each one it packs.
        ([entry]) =>
          ArchiveFiles.foreign.test(entry) && !entry.startsWith("__MACOSX/"),
      ),
    );
    const document = entries.get(ArchiveService.#jsonName);
    return document === undefined && foreign.size > 0
      ? this.#foreign(userId, foreign)
      : {
          archive: ArchiveFiles.decode(document?.(ArchiveFiles.maxJsonBytes)),
          entries,
          skipped: 0,
          unread: [],
        };
  }

  /** Read files from another app. */
  #foreign(userId: string, files: Entries): Incoming {
    const state = this.#workspace.state(userId);
    const now = this.#clock.now();
    const zone = new AccountSettings(state).timeZone();
    const { found, unread } = ArchiveFiles.readAll(files, {
      zone,
      line: new ReadingContexts(state).forLine(now, [], null),
    });
    const lists = found.flatMap((file) => file.lists);
    return {
      archive: ArchiveBuilder.build(lists, now),
      entries: new Map(),
      skipped: found.reduce((sum, { skipped }) => sum + skipped, 0),
      unread,
    };
  }

  /** Store the files that live comments point at; returns them by their id in the export. */
  async #storeFiles(
    userId: string,
    archive: Archive,
    entries: ReadonlyMap<string, (maxSize: number) => Uint8Array>,
  ): Promise<Map<string, Attachment>> {
    const byId = new Map(
      [...entries].map(([name, read]) => [name.split("/")[1] ?? "", read]),
    );
    const stored = new Map<string, Attachment>();
    for (const comment of archive.entities.comment) {
      for (const { id, name, type } of comment.attachments) {
        const read = byId.get(id);
        if (
          comment.deletedAt === null &&
          read !== undefined &&
          !stored.has(id)
        ) {
          stored.set(
            id,
            await this.#files.save(userId, name, type, read(MAX_FILE_BYTES)),
          );
        }
      }
    }
    return stored;
  }

  /** Write what an export adds. Call inside `atomically`. */
  #add(
    userId: string,
    archive: Archive,
    files: ReadonlyMap<string, Attachment>,
  ): Omit<ImportSummary, "unread"> {
    const { changes, completions, skipped } = Importer.plan(
      this.#workspace.state(userId),
      archive,
      { newId: randomUUID, files },
    );
    this.#workspace.adopt(userId, changes);
    // Adding the same days twice would make them look twice as good.
    if (this.#history.completions(userId).length === 0) {
      for (const { day, projectId, count } of completions) {
        for (let i = 0; i < count; i++) {
          this.#store.activity.insertCompletion(
            { userId, day },
            null,
            projectId,
          );
        }
      }
    }
    const added = (kind: string): number =>
      changes.filter((change) => change.kind === kind).length;
    return {
      projects: added("project"),
      tasks: added("task"),
      comments: added("comment"),
      files: files.size,
      skipped,
    };
  }
}
