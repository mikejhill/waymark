/** @file Copies of the whole server on a schedule: the database as it was, and every attached file. */

import { copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import { Logger } from "../shared/logger.ts";
import { SqliteStore } from "../store/index.ts";

/** Where backups go, and how many to keep. */
export interface BackupOptions {
  /** The folder attached files live in. */
  readonly filesDir: string;
  readonly dir: string;
  /** How many to keep; 0 turns backups off. */
  readonly keep: number;
}

/** One backup. */
export interface Backup {
  readonly name: string;
  readonly at: string;
  /** The size of the database; files are shared between backups. */
  readonly size: number;
}

/** What there is to say about backups. */
export interface BackupReport {
  readonly dir: string;
  readonly keep: number;
  /** Newest first. */
  readonly backups: readonly Backup[];
  /** How many attached files the newest one lacks. */
  readonly missing: number;
  /** Why the last attempt since the server started failed, or the folder cannot be read. */
  readonly problem: string | null;
}

/** What `BackupService` works with. */
export interface BackupServiceDependencies {
  /** The database to copy. */
  readonly store: SqliteStore;
  /** Where backups go, and how many to keep. */
  readonly options: BackupOptions;
  /** The time source. */
  readonly clock: Clock;
  /** Told which files a new backup lacks, because the server had lost them. */
  readonly onMissing: (files: readonly string[]) => void;
}

/** Makes backups, and removes old ones. */
export class BackupService {
  static readonly #name =
    /^waymark-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.db$/;
  static readonly #partial = ".partial";
  /** What an attached file is stored as. Anything else in the folder is someone's own. */
  static readonly #file = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
  /** A little under a day, so that an hourly check keeps to about the same time. */
  static readonly #intervalMs = 23.5 * 60 * 60 * 1000;

  readonly #store: SqliteStore;
  readonly #options: BackupOptions;
  readonly #clock: Clock;
  readonly #onMissing: (files: readonly string[]) => void;
  #running: Promise<Backup> | null = null;
  #problem: string | null = null;

  constructor({ store, options, clock, onMissing }: BackupServiceDependencies) {
    this.#store = store;
    this.#options = options;
    this.#clock = clock;
    this.#onMissing = onMissing;
  }

  /** The backups there are. */
  async report(): Promise<BackupReport> {
    const { dir, keep } = this.#options;
    let backups: Backup[] = [];
    let missing = 0;
    let problem = this.#problem;
    try {
      backups = keep === 0 ? [] : await this.#list();
      const [newest] = backups;
      missing =
        newest === undefined ? 0 : (await this.#missingFrom(newest)).length;
    } catch (error: unknown) {
      problem ??= BackupService.#messageOf(error);
    }
    return { dir, keep, backups, missing, problem };
  }

  /** The attached files a backup should have but lacks: the server has their names, and nothing else. */
  async #missingFrom({ name }: Backup): Promise<readonly string[]> {
    const { dir } = this.#options;
    const present = new Set(
      await BackupService.#namesIn(path.join(dir, "files")),
    );
    return SqliteStore.fileIdsIn(path.join(dir, name)).filter(
      // One that was removed since is not missed.
      (id) => !present.has(id) && this.#store.files.find(id) !== null,
    );
  }

  /** Make a backup when the last one is about a day old; returns it, or null when none was due. */
  async check(): Promise<Backup | null> {
    if (this.#options.keep === 0) {
      return null;
    }
    const [newest] = await this.#noting(async () => this.#list());
    const age =
      newest === undefined
        ? Infinity
        : this.#clock.now().getTime() - new Date(newest.at).getTime();
    return age >= BackupService.#intervalMs ? this.make() : null;
  }

  /**
   * Make a backup now. A second call while one is being made waits for the same one.
   * @throws HttpError when backups are turned off.
   */
  async make(): Promise<Backup> {
    if (this.#options.keep === 0) {
      throw new HttpError(
        400,
        "badRequest",
        "Backups are turned off on this server",
      );
    }
    this.#running ??= this.#noting(async () => {
      const backup = await this.#make();
      const missing = await this.#missingFrom(backup);
      if (missing.length > 0) {
        this.#onMissing(missing);
      }
      this.#problem = null;
      return backup;
    }).finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  /** Do some work, and remember what went wrong for the report. */
  async #noting<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error: unknown) {
      this.#problem = BackupService.#messageOf(error);
      throw error;
    }
  }

  /** Backups by date, newest first. */
  async #list(): Promise<Backup[]> {
    const { dir } = this.#options;
    const backups: Backup[] = [];
    for (const name of await BackupService.#namesIn(dir)) {
      const [, date, hour, minute, second] =
        BackupService.#name.exec(name) ?? [];
      if (date !== undefined) {
        backups.push({
          name,
          at: `${date}T${hour ?? ""}:${minute ?? ""}:${second ?? ""}.000Z`,
          size: (await stat(path.join(dir, name))).size,
        });
      }
    }
    return backups.sort((a, b) => b.at.localeCompare(a.at));
  }

  /** Copy the database and then the files it names, and remove what is too old. */
  async #make(): Promise<Backup> {
    const { dir } = this.#options;
    await this.#clearPartial();
    const stamp = this.#clock
      .now()
      .toISOString()
      .replace(/\.\d+Z$/, "Z")
      .replaceAll(":", "-");
    const name = `waymark-${stamp}.db`;
    const target = path.join(dir, name);
    this.#store.copyTo(`${target}${BackupService.#partial}`);
    await this.#copyFiles(
      SqliteStore.fileIdsIn(`${target}${BackupService.#partial}`),
    );
    // Only a backup with all its files gets its real name.
    await rename(`${target}${BackupService.#partial}`, target);
    await this.#removeOld();
    const made = (await this.#list()).find((backup) => backup.name === name);
    if (made === undefined) {
      throw new Error(`The backup ${name} disappeared`);
    }
    return made;
  }

  /** Remove what an interrupted backup left behind. */
  async #clearPartial(): Promise<void> {
    const { dir } = this.#options;
    const folders = [
      [dir, BackupService.#name],
      [path.join(dir, "files"), BackupService.#file],
    ] as const;
    for (const [folder, whole] of folders) {
      for (const name of await BackupService.#namesIn(folder)) {
        if (
          name.endsWith(BackupService.#partial) &&
          whole.test(name.slice(0, -BackupService.#partial.length))
        ) {
          await rm(path.join(folder, name), { force: true });
        }
      }
    }
  }

  /** Copy files that no earlier backup has. A stored file never changes, so one copy serves all. */
  async #copyFiles(ids: readonly string[]): Promise<void> {
    const folder = path.join(this.#options.dir, "files");
    const present = new Set(await BackupService.#namesIn(folder));
    for (const id of ids.filter((file) => !present.has(file))) {
      const target = path.join(folder, id);
      try {
        await copyFile(
          path.join(this.#options.filesDir, id),
          `${target}${BackupService.#partial}`,
        );
      } catch (error: unknown) {
        if (BackupService.#isMissing(error)) {
          // Removed since the database was copied, or lost, which the report says.
          continue;
        }
        throw error;
      }
      await rename(`${target}${BackupService.#partial}`, target);
    }
  }

  /** Remove the oldest backups beyond the number to keep, then files that none of the rest name. */
  async #removeOld(): Promise<void> {
    const { dir, keep } = this.#options;
    const all = await this.#list();
    for (const { name } of all.slice(keep)) {
      await rm(path.join(dir, name), { force: true });
    }
    const named = new Set(
      all
        .slice(0, keep)
        .flatMap(({ name }) => SqliteStore.fileIdsIn(path.join(dir, name))),
    );
    const folder = path.join(dir, "files");
    for (const id of await BackupService.#namesIn(folder)) {
      if (BackupService.#file.test(id) && !named.has(id)) {
        await rm(path.join(folder, id), { force: true });
      }
    }
  }

  /** What an error says. */
  static #messageOf(error: unknown): string {
    return Logger.textOf(error);
  }

  /** The names in a folder; none when it does not exist. */
  static async #namesIn(dir: string): Promise<string[]> {
    await mkdir(dir, { recursive: true });
    return readdir(dir);
  }

  /** True for an error that says a file does not exist. */
  static #isMissing(error: unknown): boolean {
    return error instanceof Error && "code" in error && error.code === "ENOENT";
  }
}
