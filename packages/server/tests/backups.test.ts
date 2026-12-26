/** @file Tests for scheduled backups: made daily, complete, and usable as a data folder. */

import { randomUUID } from "node:crypto";
import { cp, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BackupService } from "../src/backups/index.ts";
import { DiskBlobs, FileService } from "../src/files/index.ts";
import { ConfigError, ConfigReader } from "../src/shared/config.ts";
import { SqliteStore } from "../src/store/index.ts";
import { Harness, FakeClock } from "./harness.ts";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** A server's folder and its backups, on a real disk. */
class Disk {
  readonly root: string;
  readonly dir: string;
  readonly clock = new FakeClock();
  readonly store: SqliteStore;
  readonly files: FileService;
  readonly backups: BackupService;
  /** The files the server was told are missing. */
  readonly lost: string[] = [];

  private constructor(root: string) {
    const { clock } = this;
    const filesDir = path.join(root, "data", "files");
    const store = new SqliteStore(path.join(root, "data"));
    this.root = root;
    this.dir = path.join(root, "backups");
    this.store = store;
    this.files = new FileService({
      store,
      blobs: new DiskBlobs(filesDir),
      clock,
    });
    this.backups = new BackupService({
      store,
      options: { filesDir, dir: this.dir, keep: 2 },
      clock,
      onMissing: (files) => {
        this.lost.push(...files);
      },
    });
  }

  /** Start with a new folder, and one user. */
  static async open(): Promise<Disk> {
    const disk = new Disk(
      await mkdtemp(path.join(tmpdir(), "waymark-backup-")),
    );
    disk.store.users.insert({
      id: "mika",
      name: "Mika",
      passwordHash: "x",
      createdAt: disk.clock.now().toISOString(),
      rev: 0,
      owner: true,
    });
    return disk;
  }

  /** Attach a file with one line of text; returns its id. */
  async attach(text: string): Promise<string> {
    const { id } = await this.files.save(
      "mika",
      "note.txt",
      "text/plain",
      Buffer.from(text),
    );
    return id;
  }

  /** Leave nothing behind. */
  async close(): Promise<void> {
    this.store.close();
    await rm(this.root, { recursive: true, force: true });
  }
}

describe("BackupService", () => {
  let disk: Disk;

  beforeEach(async () => {
    disk = await Disk.open();
  });

  afterEach(async () => {
    await disk.close();
  });

  describe("backups", () => {
    it("are made once a day", async () => {
      const { backups, clock } = disk;
      expect((await backups.check())?.name).toBe(
        "waymark-2026-12-17T09-00-00Z.db",
      );
      clock.advance(HOUR);
      expect(await backups.check()).toBeNull();
      clock.advance(DAY - HOUR);
      expect((await backups.check())?.at).toBe("2026-12-18T09:00:00.000Z");
    });

    it("hold the database and files as they were, ready to start from", async () => {
      const id = await disk.attach("Turn left");
      const epoch = disk.store.epoch();
      const { name } = await disk.backups.make();
      expect(disk.store.epoch()).toBe(epoch);
      disk.store.users.delete("mika");
      await disk.files.removeUnused(new Set());

      const restored = path.join(disk.root, "restored");
      await cp(path.join(disk.dir, "files"), path.join(restored, "files"), {
        recursive: true,
      });
      await cp(path.join(disk.dir, name), path.join(restored, "waymark.db"));
      const store = new SqliteStore(restored);
      const files = new FileService({
        store,
        blobs: new DiskBlobs(path.join(restored, "files")),
        clock: disk.clock,
      });
      expect(store.users.all()).toMatchObject([{ name: "Mika", owner: true }]);
      // Devices must not take its revisions for the old server's.
      expect(store.epoch()).not.toBe(epoch);
      const { bytes } = await files.open("mika", id);
      expect(Buffer.from(bytes).toString()).toBe("Turn left");
      store.close();
    });

    it("go when they are too old, with the files only they had", async () => {
      const { backups, clock, dir, store } = disk;
      const old = await disk.attach("old");
      const kept = await disk.attach("kept");
      await backups.make();
      store.files.delete(old);
      for (let day = 0; day < 2; day++) {
        clock.advance(DAY);
        await backups.make();
      }
      const { backups: list } = await backups.report();
      expect(list.map(({ at }) => at.slice(0, 10))).toStrictEqual([
        "2026-12-19",
        "2026-12-18",
      ]);
      expect(await readdir(path.join(dir, "files"))).toStrictEqual([kept]);
    });

    it("clear up after one that was interrupted, and leave other files alone", async () => {
      const { backups, dir } = disk;
      await backups.make();
      const left = `waymark-2026-12-16T09-00-00Z.db.partial`;
      await writeFile(path.join(dir, left), "half");
      const mine = ["notes.txt", "film.partial", path.join("files", "map.png")];
      for (const file of mine) {
        await writeFile(path.join(dir, file), "mine");
      }
      disk.clock.advance(DAY);
      await backups.make();
      const names = await readdir(dir);
      expect(names).not.toContain(left);
      expect(names).toStrictEqual(expect.arrayContaining(mine.slice(0, 2)));
      expect(await readdir(path.join(dir, "files"))).toStrictEqual(["map.png"]);
    });

    it("say which files the server had lost, until it no longer wants them", async () => {
      const { backups, clock, files, root } = disk;
      const kept = await disk.attach("kept");
      const lost = await disk.attach("lost");
      await rm(path.join(root, "data", "files", lost));
      const made = await backups.make();
      expect(disk.lost).toStrictEqual([lost]);
      expect(await backups.report()).toMatchObject({
        missing: 1,
        problem: null,
        backups: [{ name: made.name }],
      });
      clock.advance(2 * DAY);
      await files.removeUnused(new Set([kept]));
      expect((await backups.report()).missing).toBe(0);
    });

    it("say why the last one failed, until one succeeds", async () => {
      const { backups, clock, dir } = disk;
      const { name } = await backups.make();
      clock.advance(DAY);
      // Something is in the way of the folder for files.
      await rm(path.join(dir, "files"), { recursive: true });
      await writeFile(path.join(dir, "files"), "");
      await expect(backups.check()).rejects.toThrow("EEXIST");
      const report = await backups.report();
      expect(report.problem).toContain("EEXIST");
      expect(report.backups).toMatchObject([{ name }]);
      // Nor can anything be read when the folder itself is gone.
      await rm(dir, { recursive: true });
      await writeFile(dir, "");
      expect(await backups.report()).toMatchObject({ backups: [], missing: 0 });
      await rm(dir);
      await backups.make();
      expect((await backups.report()).problem).toBeNull();
    });

    it("are made one at a time", async () => {
      const [first, second] = await Promise.all([
        disk.backups.make(),
        disk.backups.make(),
      ]);
      expect(second).toBe(first);
    });

    it("can be turned off", async () => {
      const off = new BackupService({
        store: disk.store,
        options: { filesDir: disk.dir, dir: disk.dir, keep: 0 },
        clock: disk.clock,
        onMissing: () => undefined,
      });
      expect(await off.check()).toBeNull();
      expect(await off.report()).toMatchObject({ keep: 0, backups: [] });
      await expect(off.make()).rejects.toThrow("turned off");
    });
  });

  describe("the backups API", () => {
    it("lets the owner see and make backups, and nobody else", async () => {
      const h = Harness.open();
      const owner = await h.signIn();
      expect((await h.send("GET", "/api/backups")).status).toBe(401);
      const made = await h.send("POST", "/api/backups", {}, owner);
      expect(await made.json()).toMatchObject({
        keep: 2,
        backups: [{ at: "2026-12-17T09:00:00.000Z" }],
      });

      const invited = await h.send("POST", "/api/people/invite", {}, owner);
      const { token } = await Harness.json<{ token: string }>(invited);
      const joined = await h.send("POST", "/api/join", {
        token,
        name: "Robin",
        password: `not-real-${randomUUID()}`,
      });
      const robin = (joined.headers.get("set-cookie") ?? "").split(";")[0];
      expect(
        (await h.send("GET", "/api/backups", undefined, robin)).status,
      ).toBe(403);
    });
  });

  describe("backup settings", () => {
    it("default to a week in the data folder", () => {
      const root = path.resolve("/srv");
      expect(ConfigReader.read({}, root).backups).toStrictEqual({
        dir: path.join(root, "data", "backups"),
        keep: 7,
      });
      expect(
        ConfigReader.read(
          { WAYMARK_BACKUP_DIR: "other", WAYMARK_BACKUP_KEEP: "0" },
          root,
        ).backups,
      ).toStrictEqual({ dir: path.join(root, "other"), keep: 0 });
    });

    it.each(["-1", "many", "1.5"])("turn down %j", (keep) => {
      expect(() =>
        ConfigReader.read({ WAYMARK_BACKUP_KEEP: keep }, "/"),
      ).toThrow(ConfigError);
    });
  });
});
