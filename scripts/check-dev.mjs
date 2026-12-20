/** @file Start both dev servers together, as a contributor does, and check that they answer over HTTPS. */

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { get } from "node:https";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";

const API_PORT = 8795;
const WEB_PORT = 8796;
const data = mkdtempSync(path.join(tmpdir(), "waymark-dev-"));
const certFile = path.join(data, "tls", "waymark.crt");
const { npm_execpath: pnpm } = process.env;
if (pnpm === undefined) {
  throw new Error("Run this with pnpm dev:check");
}

/** Run a package script of the workspace. */
function start(...args) {
  const native = !/\.[cm]?js$/.test(pnpm);
  return spawn(
    native ? pnpm : process.execPath,
    native ? args : [pnpm, ...args],
    {
      // On Windows, two programs reading one input pipe hold each other up.
      stdio: ["ignore", "inherit", "inherit"],
      detached: process.platform !== "win32",
      env: {
        ...process.env,
        WAYMARK_DATA_DIR: data,
        WAYMARK_HOST: "127.0.0.1",
        WAYMARK_PORT: String(API_PORT),
      },
    },
  );
}

/** Stop a script and everything it started. */
function stop(child) {
  if (process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]);
  } else {
    process.kill(-child.pid, "SIGTERM");
  }
}

/** Ask over HTTPS, trusting only the certificate on disk; the status, or why there is none. */
function ask(port, where) {
  return new Promise((resolve) => {
    if (!existsSync(certFile)) {
      resolve("no certificate yet");
      return;
    }
    const options = {
      host: "127.0.0.1",
      port,
      path: where,
      ca: readFileSync(certFile),
      agent: false,
      timeout: 5_000,
    };
    const request = get(options, (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    request.on("timeout", () => request.destroy(new Error("timed out")));
    request.on("error", (error) => resolve(error.message));
  });
}

const children = [
  start("--filter", "@waymark/server", "run", "dev"),
  start(
    "--filter",
    "@waymark/web",
    "run",
    "dev",
    "--host",
    "127.0.0.1",
    "--port",
    String(WEB_PORT),
    "--strictPort",
  ),
];
const wanted = [
  [API_PORT, "/api/health"],
  [WEB_PORT, "/"],
  [WEB_PORT, "/api/health"],
];
let answers = [];
for (let tries = 0; tries < 60; tries += 1) {
  answers = await Promise.all(wanted.map(([port, where]) => ask(port, where)));
  if (answers.every((answer) => answer === 200)) {
    break;
  }
  await sleep(1_000);
}
children.forEach(stop);
await sleep(1_000);
rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
const good = answers.every((answer) => answer === 200);
process.stdout.write(
  `${good ? "Both dev servers answer over HTTPS" : `Not all answered: ${answers.join(", ")}`}\n`,
);
process.exit(good ? 0 : 1);
