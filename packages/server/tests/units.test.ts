/** @file Unit tests for configuration, passwords, logging, and persistent storage. */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { hashPassword, verifyPassword } from "../src/auth/index.js";
import { DiskBlobs } from "../src/files/index.js";
import { ConfigError, loadConfig } from "../src/shared/config.js";
import { HttpError } from "../src/shared/errors.js";
import { Logger } from "../src/shared/logger.js";
import { SqliteStore } from "../src/store/index.js";

describe("configuration", () => {
  it("uses defaults", () => {
    expect(loadConfig({}, "/srv")).toEqual({
      dataDir: path.resolve("/srv", "data"),
      host: "0.0.0.0",
      port: 8080,
      webDir: null,
      secureCookies: false,
      behindProxy: false,
      publicUrl: null,
      smtp: null,
      inbound: null,
      backups: { dir: path.resolve("/srv", "data", "backups"), keep: 7 },
    });
  });

  it("reads every variable", () => {
    const config = loadConfig(
      {
        WAYMARK_DATA_DIR: "/var/waymark",
        WAYMARK_PORT: "3000",
        WAYMARK_HOST: "127.0.0.1",
        WAYMARK_WEB_DIR: "web",
        WAYMARK_SECURE_COOKIES: "true",
        WAYMARK_PUBLIC_URL: "https://tasks.example.com/",
        WAYMARK_SMTP_URL: "smtps://mail.example.com",
        WAYMARK_MAIL_FROM: "waymark@example.com",
      },
      "/srv",
    );
    expect(config).toMatchObject({
      port: 3000,
      host: "127.0.0.1",
      secureCookies: true,
      publicUrl: "https://tasks.example.com",
      smtp: { url: "smtps://mail.example.com", from: "waymark@example.com" },
      webDir: path.resolve("/srv", "web"),
    });
    expect(
      loadConfig({ WAYMARK_SECURE_COOKIES: "0" }, "/srv").secureCookies,
    ).toBe(false);
  });

  it.each([
    { WAYMARK_PORT: "http" },
    { WAYMARK_PORT: "70000" },
    { WAYMARK_SECURE_COOKIES: "yes" },
    { WAYMARK_PUBLIC_URL: "tasks" },
    { WAYMARK_SMTP_URL: "mail.example.com", WAYMARK_MAIL_FROM: "a@b.c" },
    { WAYMARK_SMTP_URL: "smtp://mail.example.com" },
    { WAYMARK_MAIL_FROM: "a@b.c" },
    { WAYMARK_PUBLIC_URL: "ftp://tasks.example.com" },
  ])("rejects %j", (env) => {
    expect(() => loadConfig(env, "/srv")).toThrow(ConfigError);
  });
});

describe("passwords", () => {
  it("verifies the right password only", async () => {
    const hash = await hashPassword("correct horse battery");
    expect(hash).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(await verifyPassword("correct horse battery", hash)).toBe(true);
    expect(await verifyPassword("wrong", hash)).toBe(false);
    expect(await verifyPassword("anything", "md5$abc")).toBe(false);
  });
});

describe("logging and errors", () => {
  it("writes one JSON line per event", () => {
    const lines: string[] = [];
    new Logger(
      { write: (text: string) => lines.push(text) },
      () => new Date("2026-12-17T09:00:00Z"),
    ).log("info", "Hello", { n: 1 });
    expect(JSON.parse(lines[0] ?? "{}")).toEqual({
      time: "2026-12-17T09:00:00.000Z",
      level: "info",
      message: "Hello",
      n: 1,
    });
    expect(new HttpError(404, "notFound", "Gone").name).toBe("HttpError");
  });
});

describe("storage", () => {
  it("keeps data across reopening and migrates only once", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "waymark-store-"));
    const first = new SqliteStore(dir);
    first.insertUser({
      id: "u1",
      name: "Mika",
      passwordHash: "x",
      createdAt: "2026-12-17T09:00:00Z",
      rev: 0,
      owner: true,
    });
    first.putEntity("u1", { kind: "label", id: "l1", rev: 1, data: "{}" });
    first.close();
    const second = new SqliteStore(dir);
    expect(second.findUser({ name: "MIKA" })?.id).toBe("u1");
    expect(second.entitiesSince("u1", 0)).toHaveLength(1);
    second.close();
  });

  it("rolls back a failed transaction", () => {
    const store = new SqliteStore(":memory:");
    expect(() =>
      store.transaction(() => {
        store.insertUser({
          id: "u1",
          name: "Mika",
          passwordHash: "x",
          createdAt: "2026-12-17T09:00:00Z",
          rev: 0,
          owner: true,
        });
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(store.countUsers()).toBe(0);
  });
});

describe("DiskBlobs", () => {
  it("writes, reads, and removes bytes, and reads a missing id as null", async () => {
    const blobs = new DiskBlobs(
      path.join(mkdtempSync(path.join(tmpdir(), "waymark-blobs-")), "files"),
    );
    expect(await blobs.read("a")).toBeNull();
    await blobs.write("a", new Uint8Array([7, 8]));
    expect(new Uint8Array((await blobs.read("a")) ?? [])).toEqual(
      new Uint8Array([7, 8]),
    );
    await blobs.remove("a");
    await blobs.remove("a");
    expect(await blobs.read("a")).toBeNull();
  });
});
