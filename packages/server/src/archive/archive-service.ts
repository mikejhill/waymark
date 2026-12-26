/** @file Exports everything in an account as one ZIP, and adds such a file to an account. */

import { randomUUID } from "node:crypto";

import { ValidationError, type Attachment } from "@waymark/core";
import {
  Archives,
  ARCHIVE_VERSION,
  CommandError,
  ArchiveBuilder,
  ReadingContexts,
  Importer,
  ForeignReader,
  AccountSettings,
  type Archive,
  type ForeignContext,
  type ForeignFile,
} from "@waymark/sync";

import { MAX_FILE_BYTES, type FileService } from "../files/index.ts";
import type { HistoryService } from "../history/index.ts";
import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { SqliteStore } from "../store/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import { readZip, writeZip, type ZipEntry } from "./zip.ts";

/** The largest export that can be read back. */
export const MAX_ARCHIVE_BYTES = 512 * 1024 * 1024;

const MAX_JSON_BYTES = 256 * 1024 * 1024;
const JSON_NAME = "waymark.json";

/** Files other apps export. */
const FOREIGN = /\.(?:csv|tsv|json|ics)$/i;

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

/** A file that could not be read. */
interface UnreadFile {
  readonly name: string;
  readonly reason: string;
}

/** The files in a ZIP by name, each read when needed. */
type Entries = ReadonlyMap<string, (maxSize: number) => Uint8Array>;

/** What an upload adds, whichever app it came from. */
interface Incoming {
  readonly archive: Archive;
  /** Where the files that comments point at are. */
  readonly entries: Entries;
  readonly skipped: number;
  readonly unread: readonly UnreadFile[];
}

/** A file's name in the ZIP: its id, then a name that every system can unpack. */
function entryName({ id, name }: Attachment): string {
  let safe = name.replace(/[<>:"/\\|?*]/g, "_");
  while (safe.endsWith(".") || safe.endsWith(" ")) {
    safe = safe.slice(0, -1);
  }
  return `files/${id}/${safe === "" ? "file" : safe}`;
}

/** The export's document as JSON, or null when there is none. */
function parseDocument(bytes: Uint8Array | undefined): unknown {
  try {
    return JSON.parse(Buffer.from(bytes ?? []).toString("utf8"));
  } catch {
    return null;
  }
}

/** The version a document says it is, or 0 when it is not an export. */
function versionOf(document: unknown): number {
  return typeof document === "object" &&
    document !== null &&
    "version" in document &&
    typeof document.version === "number"
    ? document.version
    : 0;
}

/**
 * Decode the document.
 * @throws HttpError saying what is wrong with it.
 */
function decodeArchive(bytes: Uint8Array | undefined): Archive {
  const document = parseDocument(bytes);
  const version = versionOf(document);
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
function readAll(
  files: Entries,
  context: ForeignContext,
): { readonly found: ForeignFile[]; readonly unread: UnreadFile[] } {
  const unread: UnreadFile[] = [];
  const found = [...files].flatMap(([name, read]) => {
    try {
      const text = Buffer.from(read(MAX_JSON_BYTES)).toString("utf8");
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

/** Writes and reads exports. */
export class ArchiveService {
  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #files: FileService;
  readonly #history: HistoryService;
  readonly #clock: Clock;

  constructor(
    store: SqliteStore,
    workspace: WorkspaceService,
    files: FileService,
    history: HistoryService,
    clock: Clock,
  ) {
    this.#store = store;
    this.#workspace = workspace;
    this.#files = files;
    this.#history = history;
    this.#clock = clock;
  }

  /** Everything a user has, as a ZIP, piece by piece. */
  export(userId: string): AsyncGenerator<Uint8Array> {
    return writeZip(this.#entries(userId), this.#clock.now());
  }

  /** The files in a user's export: the document, then whatever comments point at. */
  async *#entries(userId: string): AsyncGenerator<ZipEntry> {
    const archive: Archive = {
      format: "waymark",
      version: ARCHIVE_VERSION,
      exportedAt: this.#clock.now().toISOString(),
      user: {
        id: userId,
        name: this.#store.findUser({ id: userId })?.name ?? "",
      },
      entities: Archives.entitiesOf(this.#workspace.state(userId)),
      completions: [...this.#history.completions(userId)],
      history: this.#history.all(userId),
    };
    yield {
      name: JSON_NAME,
      bytes: Buffer.from(JSON.stringify(archive, null, 2)),
    };
    const visible = this.#workspace.attachmentIds(userId);
    const attachments = new Map(
      archive.entities.comment
        .flatMap((comment) => comment.attachments)
        .map((attachment) => [attachment.id, attachment]),
    );
    for (const attachment of attachments.values()) {
      const bytes = await this.#files.bytes(userId, attachment.id, visible);
      // A file that is gone stays listed in its comment, and importing says so.
      if (bytes !== null) {
        yield { name: entryName(attachment), bytes };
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
      return this.#workspace.atomically(() => {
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
    if (FOREIGN.test(name)) {
      return this.#foreign(userId, new Map([[name, () => bytes]]));
    }
    const entries = readZip(bytes);
    const foreign = new Map(
      [...entries].filter(
        // macOS puts a hidden file next to each one it packs.
        ([entry]) => FOREIGN.test(entry) && !entry.startsWith("__MACOSX/"),
      ),
    );
    const document = entries.get(JSON_NAME);
    return document === undefined && foreign.size > 0
      ? this.#foreign(userId, foreign)
      : {
          archive: decodeArchive(document?.(MAX_JSON_BYTES)),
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
    const { found, unread } = readAll(files, {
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
          this.#store.insertCompletion(userId, day, null, projectId);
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
