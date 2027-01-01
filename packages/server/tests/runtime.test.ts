/** @file Tests for the running server: its services on disk, its port, and its timed jobs. */

import { mkdtempSync, rmSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { Jobs, Listener, Services } from "../src/runtime/index.ts";
import { ConfigReader, type ServerConfig } from "../src/shared/config.ts";
import { Logger } from "../src/shared/logger.ts";
import { TlsFiles } from "../src/tls/index.ts";
import { FakeClock, Harness } from "./harness.ts";

/** One line of the log. */
interface Line {
  readonly level: string;
  readonly message: string;
  readonly error?: string;
  readonly url?: string;
  readonly fingerprint?: string;
}

/** A server as the program puts it together, in a folder of its own. */
class Running {
  static readonly #open: Running[] = [];

  readonly clock = new FakeClock();
  readonly config: ServerConfig;
  readonly services: Services;
  readonly jobs: Jobs;
  readonly #dir = mkdtempSync(path.join(tmpdir(), "waymark-run-"));
  readonly #lines: Line[] = [];
  readonly #logger = new Logger({
    write: (text: string) => this.#lines.push(Harness.parse<Line>(text)),
  });
  #listener: Listener | null = null;
  #api: Listener | null = null;

  constructor(env: Readonly<Record<string, string>> = {}) {
    const read = ConfigReader.read(
      { WAYMARK_DATA_DIR: this.#dir, WAYMARK_HOST: "127.0.0.1", ...env },
      this.#dir,
    );
    // Any free port, so that tests can run beside each other.
    this.config = { ...read, port: 0 };
    this.services = new Services({
      config: this.config,
      clock: this.clock,
      logger: this.#logger,
    });
    this.jobs = new Jobs(this.services, this.#logger);
    Running.#open.push(this);
  }

  /** End every server a test started. */
  static async endAll(): Promise<void> {
    for (const running of Running.#open.splice(0)) {
      await running.#end();
    }
  }

  /** The certificate files, or null without HTTPS. */
  get tls(): TlsFiles | null {
    const { tls } = this.config;
    return tls === null ? null : new TlsFiles(tls, this.clock);
  }

  /** The log lines with a message. */
  logged(message: string): Line[] {
    return this.#lines.filter((line) => line.message === message);
  }

  /** Listen; returns the address the log gives. */
  async listen(): Promise<URL> {
    this.#listener = new Listener({
      config: this.config,
      tls: this.tls,
      logger: this.#logger,
      version: "1.2.3",
    });
    this.#listener.start(this.services.app("1.2.3"));
    const line = await vi.waitFor(() => {
      const [found] = this.logged("Waymark is listening");
      if (found === undefined) {
        throw new Error("Not listening yet");
      }
      return found;
    });
    return new URL("/api/health", line.url);
  }

  /** Listen for the API alone, as well; returns the address the log gives. */
  async listenForApi(): Promise<URL> {
    const { api } = this.config;
    if (api === null) {
      throw new Error("The API has no port of its own");
    }
    this.#api = new Listener({
      config: { ...this.config, port: 0 },
      name: "The API",
      tls: new TlsFiles(api.tls, this.clock),
      logger: this.#logger,
      version: "1.2.3",
    });
    this.#api.start(this.services.apiApp("1.2.3"));
    return vi.waitFor(() => {
      const [line] = this.logged("The API is listening");
      if (line === undefined) {
        throw new Error("Not listening yet");
      }
      return new URL(line.url ?? "");
    });
  }

  /** Stop listening. */
  async close(): Promise<void> {
    const listener = this.#listener;
    this.#listener = null;
    await new Promise<void>((resolve) => {
      if (listener === null) {
        resolve();
      } else {
        listener.stop(resolve);
      }
    });
  }

  /** Stop everything and remove the folder. */
  async #end(): Promise<void> {
    this.jobs.stop();
    await this.close();
    this.#api?.stop(() => undefined);
    this.services.store.close();
    rmSync(this.#dir, { recursive: true, force: true });
  }
}

/** Asks a server over a real connection. */
class Caller {
  /** Get an address, trusting one certificate over HTTPS; returns the body. */
  static async get(
    url: URL,
    ca?: string,
    headers: Readonly<Record<string, string>> = {},
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const ask = url.protocol === "https:" ? httpsRequest : httpRequest;
      ask(
        url,
        { agent: false, headers, ...(ca === undefined ? {} : { ca }) },
        (answer) => {
          const chunks: Buffer[] = [];
          answer.on("data", (chunk: Buffer) => chunks.push(chunk));
          answer.on("end", () => {
            resolve(Buffer.concat(chunks).toString());
          });
        },
      )
        .on("error", reject)
        .end();
    });
  }
}

describe("the running server", () => {
  afterEach(async () => {
    vi.useRealTimers();
    await Running.endAll();
  });

  describe("the listener", () => {
    it("serves HTTPS with a certificate of its own, and says which", async () => {
      const running = new Running();
      const url = await running.listen();
      const { cert } = running.tls?.load() ?? { cert: "" };
      expect(url.protocol).toBe("https:");
      expect(JSON.parse(await Caller.get(url, cert))).toStrictEqual({
        status: "ok",
        version: "1.2.3",
      });
      expect(running.logged("Waymark is listening")).toMatchObject([
        { fingerprint: TlsFiles.fingerprint(cert) },
      ]);
      await expect(Caller.get(url)).rejects.toThrow("self-signed");
    });

    it("takes up a renewed certificate, until it is stopped", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const running = new Running();
      const url = await running.listen();
      const first = running.tls?.load().cert ?? "";
      const year = 365 * 24 * 60 * 60 * 1000;
      running.clock.advance(5 * year);
      vi.advanceTimersByTime(60_000);
      const renewed = running.tls?.load().cert ?? "";
      expect(renewed).not.toBe(first);
      expect(running.logged("Took up a new certificate")).toMatchObject([
        { fingerprint: TlsFiles.fingerprint(renewed) },
      ]);
      await expect(Caller.get(url, first)).rejects.toThrow("certificate");
      await running.close();
      running.clock.advance(5 * year);
      vi.advanceTimersByTime(60_000);
      expect(running.logged("Took up a new certificate")).toHaveLength(1);
      expect(running.logged("Could not renew the certificate")).toHaveLength(0);
    });

    it("serves the API alone on a port of its own, with the certificate it tells of", async () => {
      const running = new Running({
        WAYMARK_PLAIN_HTTP: "true",
        WAYMARK_HOME_ASSISTANT: "172.30.32.2",
        WAYMARK_API_PORT: "8443",
      });
      const url = await running.listenForApi();
      const [line] = running.logged("The API is listening");
      const person = { "x-remote-user-id": "a1" };
      const fromProxy = {
        incoming: { socket: { remoteAddress: "172.30.32.2" } },
      };
      const app = running.services.app("1.2.3");
      const opened = await app.request(
        "/api/session",
        { headers: person },
        fromProxy,
      );
      const made = await app.request(
        "/api/tokens",
        {
          method: "POST",
          headers: {
            ...person,
            cookie: Harness.cookieOf(opened),
            "x-waymark-client": "test",
          },
          body: JSON.stringify({
            name: "Agent",
            scopes: ["tasks:read", "projects:read"],
          }),
        },
        fromProxy,
      );
      const { secret, fingerprint } = await Harness.json<{
        secret: string;
        fingerprint: string;
      }>(made);
      expect(url.protocol).toBe("https:");
      expect(fingerprint).toBe(line?.fingerprint);
      const { api } = running.config;
      const cert =
        api === null ? "" : new TlsFiles(api.tls, running.clock).load().cert;
      const ask = async (at: string, token?: string): Promise<string> =>
        Caller.get(new URL(at, url), cert, {
          ...person,
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        });
      expect(await ask("/api/v1/user", secret)).toContain('"inboxId"');
      expect(await ask("/api/v1/openapi.json")).toContain('"openapi"');
      expect(await ask("/api/v1/user")).toContain('"unauthorized"');
      // Nothing of the app is there, whoever the request claims to be from.
      for (const at of ["/", "/api/session", "/api/health", "/api/tokens"]) {
        expect(await ask(at, secret)).toContain("Only the API is here");
      }
    });

    it("serves plain HTTP only when told to, with a warning", async () => {
      const running = new Running({ WAYMARK_PLAIN_HTTP: "true" });
      const url = await running.listen();
      expect(url.protocol).toBe("http:");
      expect(await Caller.get(url)).toContain('"ok"');
      expect(
        running.logged("Serving plain HTTP, because WAYMARK_PLAIN_HTTP is set"),
      ).toMatchObject([{ level: "warn" }]);
    });
  });

  describe("the timed jobs", () => {
    it("go on when one of them fails, now and later", async () => {
      vi.useFakeTimers();
      const running = new Running({ WAYMARK_PLAIN_HTTP: "true" });
      const { auth, reminders, webhooks, backups } = running.services;
      const broken = (): never => {
        throw new Error("The disk is full");
      };
      vi.spyOn(auth, "cleanUp").mockImplementation(broken);
      vi.spyOn(reminders, "check").mockImplementation(broken);
      vi.spyOn(webhooks.deliveries, "flush").mockRejectedValue(
        new Error("Off"),
      );
      const backedUp = vi.spyOn(backups, "check").mockResolvedValue(null);
      running.jobs.start();
      await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
      expect(running.logged("Could not clean up")).toMatchObject([
        { level: "error", error: "The disk is full" },
        { error: "The disk is full" },
      ]);
      expect(
        running.logged("Could not check reminders").length,
      ).toBeGreaterThan(100);
      expect(running.logged("Could not send webhooks").length).toBeGreaterThan(
        100,
      );
      expect(backedUp).toHaveBeenCalledTimes(7);
    });

    it("end when they are stopped", async () => {
      vi.useFakeTimers();
      const running = new Running({ WAYMARK_PLAIN_HTTP: "true" });
      vi.spyOn(running.services.backups, "check").mockResolvedValue(null);
      const checked = vi.spyOn(running.services.reminders, "check");
      running.jobs.start();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(checked).toHaveBeenCalledTimes(3);
      running.jobs.stop();
      await vi.advanceTimersByTimeAsync(60_000);
      expect(checked).toHaveBeenCalledTimes(3);
    });

    it("read the mailbox when there is one, and log a lasting problem once", async () => {
      vi.useFakeTimers();
      const running = new Running({
        WAYMARK_PLAIN_HTTP: "true",
        WAYMARK_IMAP_URL: "imaps://user:secret@mail.example.com",
        WAYMARK_MAIL_IN: "tasks+*@example.com",
      });
      vi.spyOn(running.services.backups, "check").mockResolvedValue(null);
      const check = vi.spyOn(running.services.inbound, "check");
      check.mockRejectedValue(new Error("Refused"));
      running.jobs.start();
      await vi.advanceTimersByTimeAsync(180_000);
      expect(running.logged("Could not read the mailbox")).toHaveLength(1);
      check.mockResolvedValueOnce(0);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(running.logged("Could not read the mailbox")).toHaveLength(2);
    });
  });
});
