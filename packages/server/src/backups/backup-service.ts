/** @file Copies of the whole server on a schedule: the database as it was, and every attached file. */

import { copyFile, mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";

import type { Clock } from "../shared/clock.js";
import { HttpError } from "../shared/errors.js";
import { fileIdsIn, type SqliteStore } from "../store/index.js";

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
}

const NAME = /^waymark-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z\.db$/;
const PARTIAL = ".partial";

/** A little under a day, so that an hourly check keeps to about the same time. */
const INTERVAL_MS = 23.5 * 60 * 60 * 1000;

/** The names in a folder; none when it does not exist. */
async function namesIn(dir: string): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  return readdir(dir);
}

/** True for an error that says a file does not exist. */
function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/** Makes backups, and removes old ones. */
export class BackupService {
  readonly #store: SqliteStore;
  readonly #options: BackupOptions;
  readonly #clock: Clock;
  #running: Promise<Backup> | null = null;

  constructor(store: SqliteStore, options: BackupOptions, clock: Clock) {
    this.#store = store;
    this.#options = options;
    this.#clock = clock;
  }

  /** The backups there are. */
  async report(): Promise<BackupReport> {
    const { dir, keep } = this.#options;
    return { dir, keep, backups: keep === 0 ? [] : await this.#list() };
  }

  /** Make a backup when the last one is about a day old; returns it, or null when none was due. */
  async check(): Promise<Backup | null> {
    if (this.#options.keep === 0) {
      return null;
    }
    const [newest] = await this.#list();
    const age =
      newest === undefined
        ? Infinity
        : this.#clock.now().getTime() - new Date(newest.at).getTime();
    return age >= INTERVAL_MS ? this.make() : null;
  }

  /**
   * Make a backup now. A second call while one is being made waits for the same one.
   * @throws HttpError when backups are turned off.
   */
  make(): Promise<Backup> {
    if (this.#options.keep === 0) {
      throw new HttpError(
        400,
        "badRequest",
        "Backups are turned off on this server",
      );
    }
    this.#running ??= this.#make().finally(() => {
      this.#running = null;
    });
    return this.#running;
  }

  /** Backups by date, newest first. */
  async #list(): Promise<Backup[]> {
    const { dir } = this.#options;
    const backups: Backup[] = [];
    for (const name of await namesIn(dir)) {
      const [, date, hour, minute, second] = NAME.exec(name) ?? [];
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
    this.#store.copyTo(`${target}${PARTIAL}`);
    await this.#copyFiles(fileIdsIn(`${target}${PARTIAL}`));
    // Only a backup with all its files gets its real name.
    await rename(`${target}${PARTIAL}`, target);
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
    for (const folder of [dir, path.join(dir, "files")]) {
      for (const name of await namesIn(folder)) {
        if (name.endsWith(PARTIAL)) {
          await rm(path.join(folder, name), { force: true });
        }
      }
    }
  }

  /** Copy files that no earlier backup has. A stored file never changes, so one copy serves all. */
  async #copyFiles(ids: readonly string[]): Promise<void> {
    const folder = path.join(this.#options.dir, "files");
    const present = new Set(await namesIn(folder));
    for (const id of ids.filter((file) => !present.has(file))) {
      const target = path.join(folder, id);
      try {
        await copyFile(
          path.join(this.#options.filesDir, id),
          `${target}${PARTIAL}`,
        );
      } catch (error: unknown) {
        if (isMissing(error)) {
          // Removed since the database was copied, so nothing points at it.
          continue;
        }
        throw error;
      }
      await rename(`${target}${PARTIAL}`, target);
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
      all.slice(0, keep).flatMap(({ name }) => fileIdsIn(path.join(dir, name))),
    );
    const folder = path.join(dir, "files");
    for (const id of await namesIn(folder)) {
      if (!named.has(id)) {
        await rm(path.join(folder, id), { force: true });
      }
    }
  }
}
