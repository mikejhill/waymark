/** @file Start both dev servers together, as a contributor does, and check that they answer over HTTPS. */

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { setDefaultCACertificates } from "node:tls";

/** Runs the workspace's package scripts with the pnpm that started this one. */
class PackageScripts {
  readonly #pnpm: string;
  readonly #env: NodeJS.ProcessEnv;
  readonly #started: ChildProcess[] = [];

  constructor(pnpm: string, env: NodeJS.ProcessEnv) {
    this.#pnpm = pnpm;
    this.#env = env;
  }

  /** Start a script. */
  start(...args: readonly string[]): void {
    const isNative = !/\.[cm]?js$/.test(this.#pnpm);
    this.#started.push(
      spawn(
        isNative ? this.#pnpm : process.execPath,
        isNative ? args : [this.#pnpm, ...args],
        {
          // On Windows, two programs reading one input pipe hold each other up.
          stdio: ["ignore", "inherit", "inherit"],
          detached: process.platform !== "win32",
          windowsHide: true,
          env: this.#env,
        },
      ),
    );
  }

  /** Stop every script and all that they started. */
  stop(): void {
    for (const { pid } of this.#started) {
      if (pid !== undefined) {
        PackageScripts.#stopTree(pid);
      }
    }
  }

  /** Stop a process and all that it started; one that is gone already is fine. */
  static #stopTree(pid: number): void {
    if (process.platform === "win32") {
      spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
        windowsHide: true,
      });
      return;
    }
    try {
      process.kill(-pid, "SIGTERM");
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "ESRCH"
      )) {
        throw error;
      }
    }
  }
}

/** Asks a server over HTTPS, trusting the certificate it left on disk. */
class Probe {
  readonly #certFile: string;
  #isTrusted = false;

  constructor(certFile: string) {
    this.#certFile = certFile;
  }

  /** The status of a page, or why there is none. */
  async ask(port: number, where: string): Promise<number | string> {
    if (!this.#trust()) {
      return "no certificate yet";
    }
    try {
      const response = await fetch(
        `https://127.0.0.1:${String(port)}${where}`,
        {
          signal: AbortSignal.timeout(5_000),
        },
      );
      await response.body?.cancel();
      return response.status;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }

  /** Trust the server's certificate in this process, once there is one. */
  #trust(): boolean {
    if (!this.#isTrusted && existsSync(this.#certFile)) {
      setDefaultCACertificates([readFileSync(this.#certFile, "utf8")]);
      this.#isTrusted = true;
    }
    return this.#isTrusted;
  }
}

/** Checks that a clean checkout can be worked on. */
class DevServersCheck {
  static readonly #apiPort = 8795;
  static readonly #webPort = 8796;
  static readonly #maxTries = 60;

  /** Start both servers, wait until they answer, and stop them again. */
  static async run(): Promise<void> {
    const { npm_execpath: pnpm } = process.env;
    if (pnpm === undefined) {
      throw new Error("Run this with pnpm dev:check");
    }
    const data = mkdtempSync(path.join(tmpdir(), "waymark-dev-"));
    const scripts = new PackageScripts(pnpm, {
      ...process.env,
      WAYMARK_DATA_DIR: data,
      // Inside the data folder: a real server's backups are not for tests.
      WAYMARK_BACKUP_DIR: "",
      WAYMARK_HOST: "127.0.0.1",
      WAYMARK_PORT: String(DevServersCheck.#apiPort),
    });
    try {
      scripts.start("--filter", "@waymark/server", "run", "dev");
      scripts.start(
        ...["--filter", "@waymark/web", "run", "dev", "--host", "127.0.0.1"],
        ...["--port", String(DevServersCheck.#webPort), "--strictPort"],
      );
      const probe = new Probe(path.join(data, "tls", "waymark.crt"));
      DevServersCheck.#report(await DevServersCheck.#answers(probe));
    } finally {
      scripts.stop();
      await sleep(1_000);
      rmSync(data, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 500,
      });
    }
  }

  /** Say how it went. */
  static #report(answers: readonly (number | string)[]): void {
    const isGood = DevServersCheck.#isGood(answers);
    process.stdout.write(
      isGood
        ? "Both dev servers answer over HTTPS\n"
        : `Not all answered: ${answers.join(", ")}\n`,
    );
    process.exitCode = isGood ? 0 : 1;
  }

  /** What the servers answer once all is well, or at the last try. */
  static async #answers(probe: Probe): Promise<readonly (number | string)[]> {
    let answers: readonly (number | string)[] = [];
    for (let tries = 0; tries < DevServersCheck.#maxTries; tries += 1) {
      answers = await Promise.all([
        probe.ask(DevServersCheck.#apiPort, "/api/health"),
        probe.ask(DevServersCheck.#webPort, "/"),
        probe.ask(DevServersCheck.#webPort, "/api/health"),
      ]);
      if (DevServersCheck.#isGood(answers)) {
        break;
      }
      await sleep(1_000);
    }
    return answers;
  }

  /** Whether every page was there. */
  static #isGood(answers: readonly (number | string)[]): boolean {
    return answers.length > 0 && answers.every((answer) => answer === 200);
  }
}

await DevServersCheck.run();
