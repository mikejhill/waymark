/** @file Run the Android app's tests on an emulator, against a real server with a data folder of its own. */

import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";

/** The emulator the tests run on. A real phone is refused: the tests change what is on it. */
class Emulator {
  readonly serial: string;

  private constructor(serial: string) {
    this.serial = serial;
  }

  /** The one in `ANDROID_SERIAL`, or the only one there is. */
  static find(): Emulator {
    const running = Emulator.#adb("devices")
      .split("\n")
      .map((line) => line.trim().split("\t"))
      .filter(([, state]) => state === "device")
      .map(([serial = ""]) => serial)
      .filter((serial) => serial.startsWith("emulator-"));
    const wanted = process.env["ANDROID_SERIAL"];
    const found = wanted ?? (running.length === 1 ? running[0] : undefined);
    if (found === undefined || !running.includes(found)) {
      throw new Error(
        `Start one emulator, or name one in ANDROID_SERIAL; running: [${running.join(", ")}]`,
      );
    }
    return new Emulator(found);
  }

  /** Have a port of this computer be the same port on the emulator, where localhost counts as safe. */
  reach(port: number): void {
    const address = `tcp:${String(port)}`;
    Emulator.#adb("-s", this.serial, "reverse", address, address);
  }

  /** Undo `reach`. */
  leave(port: number): void {
    const address = `tcp:${String(port)}`;
    Emulator.#adb("-s", this.serial, "reverse", "--remove", address);
  }

  /** Run a command of Android's tools; returns what it says. */
  static #adb(...args: readonly string[]): string {
    const sdk = process.env["ANDROID_HOME"];
    const adb =
      sdk === undefined ? "adb" : path.join(sdk, "platform-tools", "adb");
    const { status, stdout, stderr, error } = spawnSync(adb, args, {
      encoding: "utf8",
      windowsHide: true,
    });
    if (status !== 0) {
      throw new Error(
        `adb ${args.join(" ")} failed: ${error?.message ?? stderr}`,
      );
    }
    return stdout;
  }
}

/** A server as it is installed, with one account and nothing in it. */
class FreshServer {
  static readonly #maxTries = 60;
  static readonly name = "sam";
  static readonly password = "grid otter lamp ninety";

  readonly port: number;
  readonly #data = mkdtempSync(path.join(tmpdir(), "waymark-android-"));
  readonly #process: ChildProcess;

  private constructor(port: number) {
    this.port = port;
    const packages = path.resolve(import.meta.dirname, "..", "packages");
    this.#process = spawn(
      process.execPath,
      [path.join(packages, "server", "dist", "main.js")],
      {
        stdio: ["ignore", "ignore", "inherit"],
        windowsHide: true,
        env: {
          ...process.env,
          WAYMARK_DATA_DIR: this.#data,
          // Inside the data folder: a real server's backups are not for tests.
          WAYMARK_BACKUP_DIR: "",
          WAYMARK_WEB_DIR: path.join(packages, "web", "dist"),
          WAYMARK_HOST: "127.0.0.1",
          WAYMARK_PORT: String(port),
          WAYMARK_PLAIN_HTTP: "true",
        },
      },
    );
  }

  /** Where it is. */
  get address(): string {
    return `http://localhost:${String(this.port)}`;
  }

  /** Start one, and wait until it answers. */
  static async start(): Promise<FreshServer> {
    const server = new FreshServer(await FreshServer.#freePort());
    for (let tries = 0; tries < FreshServer.#maxTries; tries += 1) {
      if (await server.#answers()) {
        return server;
      }
      await sleep(500);
    }
    await server.stop();
    throw new Error("The server did not start. Was it built with pnpm build?");
  }

  /** Make the account; returns a token for the API. */
  async open(): Promise<string> {
    const { name, password } = FreshServer;
    const setup = await this.#post("/api/setup", "", { name, password });
    const cookie = setup.headers.getSetCookie()[0]?.split(";")[0] ?? "";
    const made = await this.#post("/api/tokens", cookie, {
      name: "Tests",
      scopes: [
        "tasks:read",
        "tasks:write",
        "projects:read",
        "projects:write",
        "delete",
      ],
    });
    const answer: unknown = await made.json();
    if (
      typeof answer !== "object" ||
      answer === null ||
      !("secret" in answer) ||
      typeof answer.secret !== "string"
    ) {
      throw new TypeError("The server made no token");
    }
    return answer.secret;
  }

  /** Stop it, and remove what it kept. */
  async stop(): Promise<void> {
    this.#process.kill();
    await sleep(1_000);
    rmSync(this.#data, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 500,
    });
  }

  /** Whether it answers by now. */
  async #answers(): Promise<boolean> {
    try {
      const response = await fetch(`${this.#local}/api/health`);
      await response.body?.cancel();
      return response.ok;
    } catch {
      return false;
    }
  }

  /** Send something as the web app would. */
  async #post(where: string, cookie: string, body: object): Promise<Response> {
    const response = await fetch(`${this.#local}${where}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-waymark-client": "web",
        cookie,
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`${where} failed: ${await response.text()}`);
    }
    return response;
  }

  /** Where it is from here, whatever localhost means on this computer. */
  get #local(): string {
    return `http://127.0.0.1:${String(this.port)}`;
  }

  /** A port that nothing listens on. */
  static async #freePort(): Promise<number> {
    const probe = createServer().listen(0, "127.0.0.1");
    await new Promise((resolve) => probe.once("listening", resolve));
    const address = probe.address();
    await new Promise((resolve) => probe.close(resolve));
    if (address === null || typeof address === "string") {
      throw new Error("No free port");
    }
    return address.port;
  }
}

/** The tests themselves, which Gradle builds, installs, and runs. */
class DeviceTests {
  static readonly #argument = "-Pandroid.testInstrumentationRunnerArguments";
  static readonly #folder = path.resolve(import.meta.dirname, "..", "android");

  /** Run them; returns the exit code. */
  static async run(
    emulator: Emulator,
    server: FreshServer,
    token: string,
  ): Promise<number> {
    const isWindows = process.platform === "win32";
    const told = {
      waymarkAddress: server.address,
      waymarkName: FreshServer.name,
      waymarkPassword: FreshServer.password.replaceAll(" ", "+"),
      waymarkToken: token,
    };
    const gradle = spawn(
      isWindows ? "cmd.exe" : "./gradlew",
      [
        ...(isWindows
          ? ["/c", path.join(DeviceTests.#folder, "gradlew.bat")]
          : []),
        "connectedDebugAndroidTest",
        ...Object.entries(told).map(
          ([name, value]) => `${DeviceTests.#argument}.${name}=${value}`,
        ),
        ...process.argv.slice(2),
      ],
      {
        cwd: DeviceTests.#folder,
        stdio: ["ignore", "inherit", "inherit"],
        windowsHide: true,
        env: { ...process.env, ANDROID_SERIAL: emulator.serial },
      },
    );
    return new Promise((resolve) =>
      gradle.once("exit", (code) => {
        resolve(code ?? 1);
      }),
    );
  }
}

/** The whole run, from the emulator to the exit code. */
class AndroidRun {
  /** Run the tests, and leave nothing running. */
  static async run(): Promise<void> {
    const emulator = Emulator.find();
    const server = await FreshServer.start();
    try {
      const token = await server.open();
      emulator.reach(server.port);
      try {
        process.exitCode = await DeviceTests.run(emulator, server, token);
      } finally {
        emulator.leave(server.port);
      }
    } finally {
      await server.stop();
    }
  }
}

await AndroidRun.run();
