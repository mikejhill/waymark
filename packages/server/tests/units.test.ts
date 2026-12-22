/** @file Unit tests for configuration, passwords, logging, and persistent storage. */

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { describe, expect, it } from "vitest";

import {
  AuthService,
  hashPassword,
  verifyPassword,
} from "../src/auth/index.js";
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
      port: 8443,
      webDir: null,
      tls: {
        kind: "made",
        dir: path.resolve("/srv", "data", "tls"),
        names: [],
      },
      secureCookies: true,
      behindProxy: false,
      publicUrl: null,
      smtp: null,
      inbound: null,
      backups: { dir: path.resolve("/srv", "data", "backups"), keep: 7 },
    });
  });

  it("keeps port 8080 for plain HTTP", () => {
    const port = (env: Record<string, string>): number =>
      loadConfig(env, "/srv").port;
    expect(port({ WAYMARK_PLAIN_HTTP: "true", WAYMARK_PORT: "" })).toBe(8080);
    expect(port({ WAYMARK_PLAIN_HTTP: "true", WAYMARK_PORT: "81" })).toBe(81);
    expect(port({ WAYMARK_PORT: "" })).toBe(8443);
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
    // Over HTTPS there is no turning it off; in front of plain HTTP it is the owner's word.
    const cookies = (env: Record<string, string>): boolean =>
      loadConfig(env, "/srv").secureCookies;
    expect(cookies({ WAYMARK_SECURE_COOKIES: "false" })).toBe(true);
    expect(
      cookies({ WAYMARK_SECURE_COOKIES: "true", WAYMARK_PLAIN_HTTP: "true" }),
    ).toBe(true);
  });

  it("serves plain HTTP only when that is asked for", () => {
    const plain = loadConfig({ WAYMARK_PLAIN_HTTP: "true" }, "/srv");
    expect(plain.tls).toBeNull();
    expect(plain.secureCookies).toBe(false);
    expect(loadConfig({ WAYMARK_PLAIN_HTTP: "" }, "/srv").tls).not.toBeNull();
  });

  it("takes the owner's certificate, or names for its own", () => {
    expect(
      loadConfig(
        { WAYMARK_TLS_CERT: "a.crt", WAYMARK_TLS_KEY: "a.key" },
        "/srv",
      ).tls,
    ).toEqual({
      kind: "files",
      cert: path.resolve("/srv", "a.crt"),
      key: path.resolve("/srv", "a.key"),
    });
    expect(
      loadConfig({ WAYMARK_TLS_NAMES: "Laptop, 192.168.1.20," }, "/srv").tls,
    ).toMatchObject({ names: ["laptop", "192.168.1.20"] });
  });

  it.each([
    { WAYMARK_PORT: "http" },
    { WAYMARK_PORT: "70000" },
    { WAYMARK_SECURE_COOKIES: "yes" },
    { WAYMARK_PLAIN_HTTP: "yes" },
    { WAYMARK_TLS_CERT: "a.crt" },
    { WAYMARK_TLS_KEY: "a.key" },
    { WAYMARK_PLAIN_HTTP: "true", WAYMARK_TLS_CERT: "a", WAYMARK_TLS_KEY: "b" },
    { WAYMARK_TLS_NAMES: "https://tasks.example.com" },
    { WAYMARK_TLS_NAMES: "fe80::1%eth0" },
    {
      WAYMARK_TLS_NAMES: Array.from(
        { length: 101 },
        (_, n) => `h${String(n)}`,
      ).join(),
    },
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
    first.putEntity(
      "u1",
      { kind: "label", id: "l1", rev: 1, data: "{}" },
      "2026-12-17T09:00:00.000Z",
    );
    first.close();
    const second = new SqliteStore(dir);
    expect(second.findUser({ name: "MIKA" })?.id).toBe("u1");
    expect(second.entitiesSince("u1", 0)).toHaveLength(1);
    second.close();
  });

  it("counts what it recorded before it kept the time from the update on", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "waymark-store-"));
    const now = "2026-12-17T09:00:00.000Z";
    const first = new SqliteStore(dir);
    first.insertUser({
      id: "u1",
      name: "Mika",
      passwordHash: "x",
      createdAt: now,
      rev: 1,
      owner: true,
    });
    first.insertCommand("u1", "c1", { rev: 1, error: null }, now);
    first.putEntity("u1", { kind: "label", id: "l1", rev: 1, data: null }, now);
    first.close();
    const db = new DatabaseSync(path.join(dir, "waymark.db"));
    const version = Number(
      db.prepare("PRAGMA user_version").get()?.["user_version"],
    );
    db.exec(`DROP INDEX commands_by_time;
      DROP INDEX entities_by_removal;
      ALTER TABLE commands DROP COLUMN at;
      ALTER TABLE entities DROP COLUMN removed_at;
      ALTER TABLE users DROP COLUMN forgotten_rev;
      PRAGMA user_version = ${String(version - 1)};`);
    db.close();

    const second = new SqliteStore(dir);
    expect(
      second.forgetBefore(new Date(Date.now() - 60_000).toISOString()),
    ).toBe(0);
    expect(second.findCommand("u1", "c1")).not.toBeNull();
    expect(
      second.forgetBefore(new Date(Date.now() + 60_000).toISOString()),
    ).toBe(2);
    expect(second.forgottenRev("u1")).toBe(1);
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

describe("sessions", () => {
  it("from plain HTTP are worth nothing over HTTPS", async () => {
    const store = new SqliteStore(":memory:");
    const clock = { now: () => new Date("2026-12-17T12:00:00Z") };
    const service = (overHttps: boolean): AuthService =>
      new AuthService(store, clock, () => undefined, overHttps);
    const { token } = await service(false).setup("Mika", "a long password");
    expect(service(false).authenticate(token)?.name).toBe("Mika");
    expect(service(true).authenticate(token)).toBeNull();
    store.close();
  });
});
