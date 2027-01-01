/** @file Unit tests for configuration, passwords, logging, and persistent storage. */

import assert from "node:assert/strict";
import { scryptSync } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { describe, expect, it } from "vitest";

import { AuthService } from "../src/auth/index.ts";
import { DiskBlobs } from "../src/files/index.ts";
import type { Clock } from "../src/shared/clock.ts";
import {
  ConfigError,
  ConfigReader,
  type ServerConfig,
} from "../src/shared/config.ts";
import { HttpError } from "../src/shared/errors.ts";
import { Logger } from "../src/shared/logger.ts";
import { SqliteStore } from "../src/store/index.ts";
import { TokenScopes } from "../src/tokens/index.ts";

/** Signs in with a limited number of guesses. */
class Guesses {
  static readonly here = { address: "192.0.2.1", device: "Firefox on Linux" };
  /** Takes back what the update to 1.7 added to the database. */
  static readonly undoSecurity = `
  DROP INDEX activity_by_time;
  ALTER TABLE completions DROP COLUMN past;
  DROP TABLE meanings;
  DROP TABLE assists;
  DROP INDEX invites_by_user;
  ALTER TABLE invites DROP COLUMN user_id;
  ALTER TABLE users DROP COLUMN waiting;
  DROP TABLE home_assistant_users;
  DROP INDEX sessions_by_id;
  DROP INDEX sessions_by_user;
  ALTER TABLE sessions DROP COLUMN id;
  ALTER TABLE sessions DROP COLUMN last_seen_at;
  ALTER TABLE sessions DROP COLUMN confirmed_at;
  ALTER TABLE sessions DROP COLUMN address;
  ALTER TABLE sessions DROP COLUMN first_address;
  ALTER TABLE sessions DROP COLUMN device;
  ALTER TABLE push_subscriptions DROP COLUMN session_id;
  DROP TABLE security_events;
  DROP TABLE two_step;
  DROP TABLE recovery_codes;
  DROP TABLE password_resets;
  DROP TABLE recovery_addresses;
  ALTER TABLE tokens DROP COLUMN expires_at;
  ALTER TABLE tokens DROP COLUMN scopes;
  ALTER TABLE tokens ADD COLUMN access TEXT NOT NULL DEFAULT 'read';`;

  /** A service for accounts that sends nothing. */
  static authFor(
    store: SqliteStore,
    clock: Clock,
    overHttps: boolean,
  ): AuthService {
    const refuse = async (): Promise<boolean> => Promise.resolve(false);
    return new AuthService({
      store,
      clock,
      options: {
        initialize: () => undefined,
        overHttps,
        sendAlert: () => undefined,
        recoveryMail: {
          available: false,
          code: refuse,
          link: refuse,
          replaced: refuse,
        },
        onError: () => undefined,
      },
    });
  }
}

describe("configuration", () => {
  it("uses defaults", () => {
    expect(ConfigReader.read({}, "/srv")).toStrictEqual({
      dataDir: path.resolve("/srv", "data"),
      host: "0.0.0.0",
      homeAssistantProxy: null,
      api: null,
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

  it("reads a port for the API alone, inside Home Assistant only", () => {
    const read = (env: Record<string, string>): ServerConfig["api"] =>
      ConfigReader.read(
        {
          WAYMARK_PLAIN_HTTP: "true",
          WAYMARK_HOME_ASSISTANT: "172.30.32.2",
          ...env,
        },
        "/srv",
      ).api;
    expect(read({ WAYMARK_API_PORT: "" })).toBeNull();
    expect(
      read({ WAYMARK_API_PORT: "8443", WAYMARK_TLS_NAMES: "ha.local" }),
    ).toStrictEqual({
      port: 8443,
      tls: {
        kind: "made",
        dir: path.resolve("/srv", "data", "tls"),
        names: ["ha.local"],
      },
    });
    const cert = { WAYMARK_API_PORT: "8443", WAYMARK_API_TLS_CERT: "a.crt" };
    expect(read({ ...cert, WAYMARK_API_TLS_KEY: "a.key" })?.tls).toStrictEqual({
      kind: "files",
      cert: path.resolve("/srv", "a.crt"),
      key: path.resolve("/srv", "a.key"),
    });
    expect(() => read(cert)).toThrow("must be set together");
    expect(() => read({ WAYMARK_API_PORT: "8080" })).toThrow("another port");
    expect(() => read({ WAYMARK_API_PORT: "http" })).toThrow(
      "WAYMARK_API_PORT must be a port number",
    );
    expect(() =>
      read({ WAYMARK_API_PORT: "8444", WAYMARK_HOME_ASSISTANT: "" }),
    ).toThrow("needs WAYMARK_HOME_ASSISTANT");
  });

  it("keeps port 8080 for plain HTTP", () => {
    const port = (env: Record<string, string>): number =>
      ConfigReader.read(env, "/srv").port;
    expect(port({ WAYMARK_PLAIN_HTTP: "true", WAYMARK_PORT: "" })).toBe(8080);
    expect(port({ WAYMARK_PLAIN_HTTP: "true", WAYMARK_PORT: "81" })).toBe(81);
    expect(port({ WAYMARK_PORT: "" })).toBe(8443);
  });

  it("reads every variable", () => {
    const config = ConfigReader.read(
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
      smtp: {
        url: "smtps://mail.example.com",
        from: "waymark@example.com",
        allowPlain: false,
      },
      webDir: path.resolve("/srv", "web"),
    });
    // Over HTTPS there is no turning it off; in front of plain HTTP it is the owner's word.
    const cookies = (env: Record<string, string>): boolean =>
      ConfigReader.read(env, "/srv").secureCookies;
    expect(cookies({ WAYMARK_SECURE_COOKIES: "false" })).toBe(true);
    expect(
      cookies({ WAYMARK_SECURE_COOKIES: "true", WAYMARK_PLAIN_HTTP: "true" }),
    ).toBe(true);
  });

  it("takes a sender with a display name", () => {
    const smtp = {
      WAYMARK_SMTP_URL: "smtps://mail.example.com",
      WAYMARK_MAIL_FROM: "Mika's Tasks <waymark@example.com>",
    };
    expect(ConfigReader.read(smtp, "/srv").smtp?.from).toBe(
      "Mika's Tasks <waymark@example.com>",
    );
  });

  it("lets mail go without encryption only when that is asked for", () => {
    const read = (env: Record<string, string>): ServerConfig =>
      ConfigReader.read(
        {
          WAYMARK_SMTP_URL: "smtp://mail.example.com",
          WAYMARK_MAIL_FROM: "waymark@example.com",
          WAYMARK_IMAP_URL: "imap://mail.example.com",
          WAYMARK_MAIL_IN: "tasks+*@example.com",
          ...env,
        },
        "/srv",
      );
    const either = read({});
    expect(either.smtp?.allowPlain).toBe(false);
    expect(either.inbound?.allowPlain).toBe(false);
    expect(read({ WAYMARK_PLAIN_SMTP: "true" })).toMatchObject({
      smtp: { allowPlain: true },
      inbound: { allowPlain: false },
    });
    expect(read({ WAYMARK_PLAIN_IMAP: "true" })).toMatchObject({
      smtp: { allowPlain: false },
      inbound: { allowPlain: true },
    });
  });

  it("serves plain HTTP only when that is asked for", () => {
    const plain = ConfigReader.read({ WAYMARK_PLAIN_HTTP: "true" }, "/srv");
    expect(plain.tls).toBeNull();
    expect(plain.secureCookies).toBe(false);
    expect(
      ConfigReader.read({ WAYMARK_PLAIN_HTTP: "" }, "/srv").tls,
    ).not.toBeNull();
  });

  it("takes the owner's certificate, or names for its own", () => {
    expect(
      ConfigReader.read(
        { WAYMARK_TLS_CERT: "a.crt", WAYMARK_TLS_KEY: "a.key" },
        "/srv",
      ).tls,
    ).toStrictEqual({
      kind: "files",
      cert: path.resolve("/srv", "a.crt"),
      key: path.resolve("/srv", "a.key"),
    });
    expect(
      ConfigReader.read({ WAYMARK_TLS_NAMES: "Laptop, 192.168.1.20," }, "/srv")
        .tls,
    ).toMatchObject({ names: ["laptop", "192.168.1.20"] });
  });

  it.each([
    { WAYMARK_PORT: "http" },
    { WAYMARK_PORT: "70000" },
    { WAYMARK_SECURE_COOKIES: "yes" },
    { WAYMARK_PLAIN_HTTP: "yes" },
    { WAYMARK_PLAIN_SMTP: "yes" },
    { WAYMARK_PLAIN_IMAP: "yes" },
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
    {
      WAYMARK_SMTP_URL: "smtp://mail.example.com",
      WAYMARK_MAIL_FROM: "Waymark <a@example.com> via Tasks",
    },
    {
      WAYMARK_SMTP_URL: "smtp://mail.example.com",
      WAYMARK_MAIL_FROM: "a@example.com, b@example.com",
    },
    { WAYMARK_PUBLIC_URL: "ftp://tasks.example.com" },
  ])("rejects %j", (env) => {
    expect(() => ConfigReader.read(env, "/srv")).toThrow(ConfigError);
  });
});

describe("logging and errors", () => {
  it("writes one JSON line per event", () => {
    const lines: string[] = [];
    new Logger(
      { write: (text: string) => lines.push(text) },
      () => new Date("2026-12-17T09:00:00Z"),
    ).log("info", "Hello", { n: 1 });
    expect(JSON.parse(lines[0] ?? "{}")).toStrictEqual({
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
    first.users.insert({
      id: "u1",
      name: "Mika",
      passwordHash: "x",
      createdAt: "2026-12-17T09:00:00Z",
      rev: 0,
      owner: true,
    });
    first.entities.put(
      "u1",
      { kind: "label", id: "l1", rev: 1, data: "{}" },
      "2026-12-17T09:00:00.000Z",
    );
    first.close();
    const second = new SqliteStore(dir);
    expect(second.users.find({ name: "MIKA" })?.id).toBe("u1");
    expect(second.entities.since("u1", 0)).toHaveLength(1);
    second.close();
  });

  it("counts what it recorded before it kept the time from the update on", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "waymark-store-"));
    const now = "2026-12-17T09:00:00.000Z";
    const first = new SqliteStore(dir);
    first.users.insert({
      id: "u1",
      name: "Mika",
      passwordHash: "x",
      createdAt: now,
      rev: 1,
      owner: true,
    });
    first.commands.insert("u1", "c1", { rev: 1, error: null }, now);
    first.entities.put(
      "u1",
      { kind: "label", id: "l1", rev: 1, data: null },
      now,
    );
    first.close();
    const db = new DatabaseSync(path.join(dir, "waymark.db"));
    db.exec(`${Guesses.undoSecurity}
      DROP INDEX commands_by_time;
      DROP INDEX entities_by_removal;
      ALTER TABLE commands DROP COLUMN at;
      ALTER TABLE entities DROP COLUMN removed_at;
      ALTER TABLE users DROP COLUMN forgotten_rev;
      PRAGMA user_version = 12;`);
    db.close();

    const second = new SqliteStore(dir);
    expect(
      second.forgetBefore(new Date(Date.now() - 60_000).toISOString()),
    ).toBe(0);
    expect(second.commands.find("u1", "c1")).not.toBeNull();
    expect(
      second.forgetBefore(new Date(Date.now() + 60_000).toISOString()),
    ).toBe(2);
    expect(second.users.forgottenRev("u1")).toBe(1);
    second.close();
  });

  it("keeps people signed in and their passwords working across the update to 1.7", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "waymark-store-"));
    const clock = { now: () => new Date("2026-12-17T09:00:00.000Z") };
    const service = (store: SqliteStore): AuthService =>
      Guesses.authFor(store, clock, true);
    const first = new SqliteStore(dir);
    const { token, user } = await service(first).accounts.setup(
      "Mika",
      "correct horse battery",
      Guesses.here,
    );
    first.close();
    // As version 1.6 left it: an scrypt hash, and none of what 1.7 added.
    const salt = Buffer.from("0123456789abcdef");
    const key = scryptSync("short pass", salt, 32, {
      N: 32_768,
      r: 8,
      p: 1,
      maxmem: 128 * 1024 * 1024,
    });
    const db = new DatabaseSync(path.join(dir, "waymark.db"));
    db.exec(`${Guesses.undoSecurity} PRAGMA user_version = 13;`);
    db.prepare(
      "INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) VALUES ('e', ?, 'k', 'a', '')",
    ).run(user.id);
    db.prepare(
      "INSERT INTO tokens (id, token_hash, user_id, name, access, created_at) VALUES ('t', 'h', ?1, 'Old', 'read', ''), ('u', 'i', ?1, 'Older', 'write', '')",
    ).run(user.id);
    db.prepare("UPDATE users SET password_hash = ?").run(
      `scrypt$32768$8$1$${salt.toString("base64url")}$${key.toString("base64url")}`,
    );
    db.close();

    const second = new SqliteStore(dir);
    const auth = service(second);
    const session = auth.authenticate(token, Guesses.here);
    expect(session?.user).toStrictEqual(user);
    // Tokens go on as they did.
    expect(second.tokens.of(user.id)).toMatchObject([
      {
        name: "Old",
        expiresAt: null,
        scopes: ["tasks:read", "projects:read"],
      },
      { name: "Older", scopes: [...TokenScopes.all.keys()] },
    ]);
    // Nothing says when the password was last given in it.
    expect(() => {
      if (session !== null) {
        auth.password.requireConfirmed(session);
      }
    }).toThrow("Enter your password to go on");
    expect(second.sessions.of(user.id, "2026-12-17")).toMatchObject([
      {
        ...Guesses.here,
        lastSeenAt: "2026-12-17T09:00:00.000Z",
        firstAddress: "",
      },
    ]);
    await expect(
      auth.signIns.start("Mika", "wrong pass", Guesses.here),
    ).rejects.toThrow();
    expect(second.users.find({ name: "Mika" })?.passwordHash).toMatch(
      /^scrypt/,
    );
    // Shorter than a new one may be, but it was fine then.
    await auth.signIns.start("Mika", "short pass", Guesses.here);
    expect(second.users.find({ name: "Mika" })?.passwordHash).toMatch(
      /^argon2id\$65536\$3\$4\$/,
    );
    const again = await auth.signIns.start("Mika", "short pass", Guesses.here);

    // Reminders go on, until a device is signed out that may be the one they go to.
    const reached = (): boolean[] =>
      second.push.of(user.id, "2026-12-17").map(({ signedIn }) => signedIn);
    expect(reached()).toStrictEqual([true]);
    expect(
      second.push.of(user.id, "2028-01-01").map((one) => one.signedIn),
    ).toStrictEqual([false]);
    const here = auth.authenticate(
      "token" in again ? again.token : undefined,
      Guesses.here,
    );
    assert.ok(here !== null);
    assert.ok(session !== null);
    auth.endDevice(here, session.session.id);
    expect(reached()).toStrictEqual([false]);
    second.close();
  });

  it("rolls back a failed transaction", () => {
    const store = new SqliteStore(":memory:");
    expect(() =>
      store.transaction(() => {
        store.users.insert({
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
    expect(store.users.count()).toBe(0);
  });
});

describe("DiskBlobs", () => {
  it("writes, reads, and removes bytes, and reads a missing id as null", async () => {
    const blobs = new DiskBlobs(
      path.join(mkdtempSync(path.join(tmpdir(), "waymark-blobs-")), "files"),
    );
    expect(await blobs.read("a")).toBeNull();
    await blobs.write("a", new Uint8Array([7, 8]));
    expect(new Uint8Array((await blobs.read("a")) ?? [])).toStrictEqual(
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
      Guesses.authFor(store, clock, overHttps);
    const { token } = await service(false).accounts.setup(
      "Mika",
      "correct horse battery",
      Guesses.here,
    );
    expect(service(false).authenticate(token, Guesses.here)?.user.name).toBe(
      "Mika",
    );
    expect(service(true).authenticate(token, Guesses.here)).toBeNull();
    store.close();
  });
});
