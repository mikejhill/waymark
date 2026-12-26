/** @file The built server on a new data folder, as a load test needs it. */

import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { setDefaultCACertificates } from "node:tls";

/** Runs `dist/main.js` over HTTPS, and removes all that it left behind. */
export class BuiltServer {
  static readonly #package = path.resolve(import.meta.dirname, "..");
  static readonly #maxTries = 100;

  readonly #data = mkdtempSync(path.join(tmpdir(), "waymark-load-"));
  #process: ChildProcess | null = null;

  /** Start it on a free port, and return its address once it answers. */
  async start(): Promise<string> {
    const port = await BuiltServer.#freePort();
    const main = path.join(BuiltServer.#package, "dist", "main.js");
    if (!existsSync(main)) {
      throw new Error("Build the server first: pnpm build");
    }
    this.#process = spawn(process.execPath, [main], {
      stdio: ["ignore", "ignore", "inherit"],
      windowsHide: true,
      env: {
        ...BuiltServer.#environment(),
        NODE_ENV: "production",
        WAYMARK_DATA_DIR: this.#data,
        WAYMARK_HOST: "127.0.0.1",
        WAYMARK_PORT: String(port),
      },
    });
    const address = `https://127.0.0.1:${String(port)}`;
    await this.#untilUp(`${address}/api/health`);
    return address;
  }

  /** Stop it and delete its data. */
  async stop(): Promise<void> {
    const running = this.#process;
    if (running?.exitCode === null && running.kill()) {
      await once(running, "exit");
    }
    rmSync(this.#data, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 200,
    });
  }

  /** This process's environment without settings of a real server, whose backups are not for tests. */
  static #environment(): NodeJS.ProcessEnv {
    return Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !name.toUpperCase().startsWith("WAYMARK_"),
      ),
    );
  }

  /** Wait until it answers, trusting the certificate that it made. */
  async #untilUp(url: string): Promise<void> {
    const certificate = path.join(this.#data, "tls", "waymark.crt");
    for (let tries = 0; tries < BuiltServer.#maxTries; tries++) {
      if (existsSync(certificate)) {
        setDefaultCACertificates([readFileSync(certificate, "utf8")]);
        if (await BuiltServer.#answers(url)) {
          return;
        }
      }
      await sleep(100);
    }
    throw new Error("The server did not start");
  }

  /** Whether a page can be had already. */
  static async #answers(url: string): Promise<boolean> {
    try {
      const { ok } = await fetch(url);
      return ok;
    } catch {
      return false;
    }
  }

  /** A port that nothing uses. */
  static async #freePort(): Promise<number> {
    const probe = createServer().listen(0, "127.0.0.1");
    await once(probe, "listening");
    const address = probe.address();
    probe.close();
    await once(probe, "close");
    if (address === null || typeof address === "string") {
      throw new Error("There is no free port");
    }
    return address.port;
  }
}
