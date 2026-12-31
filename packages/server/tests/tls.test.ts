/** @file Tests for the server's certificate: what it is for, and when a new one is made. */

import { X509Certificate } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { createServer, get } from "node:https";
import { hostname, tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Certificates } from "../src/tls/certificate.ts";
import { TlsError, TlsFiles } from "../src/tls/index.ts";
import { Harness } from "./harness.ts";

const DAY = 24 * 60 * 60 * 1000;

describe("the certificate", () => {
  let dir = "";
  let now = new Date();
  const clock = { now: () => now };
  const made = (...names: string[]): TlsFiles =>
    new TlsFiles({ kind: "made", dir: path.join(dir, "tls"), names }, clock);

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "waymark-tls-"));
    now = new Date();
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("is for this computer and the names asked for, and is no authority", () => {
    const pair = made(
      "tasks.example.com",
      "192.168.1.20",
      "fd00::12:0:1",
    ).load();
    const cert = new X509Certificate(pair.cert);
    expect(cert.checkHost("localhost")).toBe("localhost");
    expect(cert.checkHost("tasks.example.com")).toBe("tasks.example.com");
    expect(cert.checkHost("example.com")).toBeUndefined();
    expect(cert.subjectAltName?.toLowerCase()).toContain(
      `dns:${hostname().toLowerCase()}`,
    );
    for (const address of [
      "127.0.0.1",
      "::1",
      "192.168.1.20",
      "fd00::12:0:1",
    ]) {
      expect(cert.checkIP(address)).toBe(address);
    }
    expect(cert.ca).toBe(false);
    expect(cert.verify(cert.publicKey)).toBe(true);
    expect(TlsFiles.fingerprint(pair.cert)).toBe(cert.fingerprint256);
  });

  it("serves a connection that trusts it", async () => {
    const { cert, key } = made().load();
    const server = createServer({ cert, key }, (_request, response) => {
      response.end("hello");
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const { port } = Harness.addressOf(server);
    const status = await new Promise((resolve, reject) => {
      get({ host: "127.0.0.1", port, ca: cert, agent: false }, (response) => {
        response.resume();
        resolve(response.statusCode);
      }).on("error", reject);
    });
    server.close();
    expect(status).toBe(200);
  });

  it("is kept until it is about to run out", () => {
    const first = made().load();
    expect(first.made).toBe(true);
    now = new Date(now.getTime() + 700 * DAY);
    expect(made().load()).toStrictEqual({ ...first, made: false });
    now = new Date(now.getTime() + 100 * DAY);
    const second = made().load();
    expect(second.made).toBe(true);
    expect(second.cert).not.toBe(first.cert);
  });

  it("is told of without making one, so that it is the one being served", () => {
    expect(made().madeFingerprint()).toBeNull();
    const { cert } = made().load();
    now = new Date(now.getTime() + 800 * DAY);
    expect(made().madeFingerprint()).toBe(TlsFiles.fingerprint(cert));
  });

  it("tells its names only when it is the owner's own", () => {
    const pair = made("home.example.com", "*.example.org", "10.0.0.2").load();
    const cert = path.join(dir, "own.crt");
    const own = new TlsFiles({ kind: "files", cert, key: "own.key" }, clock);
    expect(own.ownNames()).toStrictEqual([]);
    writeFileSync(cert, pair.cert.slice(0, 200));
    expect(own.ownNames()).toStrictEqual([]);
    writeFileSync(cert, pair.cert);
    expect(own.ownNames()).toStrictEqual(
      expect.arrayContaining(["home.example.com", "*.example.org"]),
    );
    expect(own.ownNames()).not.toContain("10.0.0.2");
    expect(made().ownNames()).toStrictEqual([]);
  });

  it("is made again when the clock was ahead and was set right", () => {
    const today = now;
    now = new Date(today.getTime() + 2 * DAY);
    made().load();
    now = today;
    expect(made().load().made).toBe(true);
  });

  it("does not wait forever for a process that was stopped while making one", () => {
    const turn = path.join(dir, "tls", "making");
    mkdirSync(turn, { recursive: true });
    const longAgo = new Date(Date.now() - 60_000);
    utimesSync(turn, longAgo, longAgo);
    expect(made().load().made).toBe(true);
    expect(existsSync(turn)).toBe(false);
  });

  it("is made again for a name it lacks", () => {
    made().load();
    expect(made("laptop").load().made).toBe(true);
    expect(made("laptop").load().made).toBe(false);
    // Asking for less is no reason to make people trust a new one.
    expect(made().load().made).toBe(false);
  });

  it("is made again when its files are broken or do not belong together", () => {
    const files = made();
    const key = path.join(dir, "tls", "waymark.key");
    files.load();
    writeFileSync(files.certFile, "half a certif");
    expect(files.load().made).toBe(true);
    const other = new TlsFiles(
      { kind: "made", dir: path.join(dir, "other"), names: [] },
      clock,
    );
    writeFileSync(key, other.load().key);
    expect(files.load().made).toBe(true);
  });

  it("is written for dates after 2049 too", () => {
    now = new Date("2049-06-01T00:00:00Z");
    const cert = new X509Certificate(made().load().cert);
    expect(cert.validToDate.getUTCFullYear()).toBe(2051);
  });

  it("is never touched when it is the owner's", () => {
    const { cert, key } = made().load();
    const settings = {
      kind: "files",
      cert: path.join(dir, "own.crt"),
      key: path.join(dir, "own.key"),
    } as const;
    const files = new TlsFiles(settings, clock);
    expect(() => files.load()).toThrow("Cannot read");
    // A renewal that is only half written must not replace what works.
    writeFileSync(settings.cert, cert);
    writeFileSync(settings.key, "");
    expect(() => files.load()).toThrow("not complete");
    const other = Certificates.selfSigned(["localhost"], now);
    writeFileSync(settings.key, other.key);
    expect(() => files.load()).toThrow("does not belong");
    writeFileSync(settings.key, key);
    const today = now;
    now = new Date(today.getTime() - 2 * DAY);
    expect(() => files.load()).toThrow(TlsError);
    now = today;
    now = new Date(now.getTime() + 2000 * DAY);
    expect(files.load()).toStrictEqual({ cert, key, made: false });
    expect(readFileSync(settings.cert, "utf8")).toBe(cert);
  });
});
