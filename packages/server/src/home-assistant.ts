/** @file Starts the server as a Home Assistant app: takes the app's options, and gives up root. */

import { chownSync, lchownSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** The app's own program, which hands over to the server's. */
class HomeAssistantStart {
  static readonly #dataDir = "/data";
  static readonly #account = "node";
  static readonly #id = 1000;
  /** The app's options, and the settings they stand for. */
  static readonly #settings = [
    ["smtp_url", "WAYMARK_SMTP_URL"],
    ["mail_from", "WAYMARK_MAIL_FROM"],
    ["imap_url", "WAYMARK_IMAP_URL"],
    ["mail_in", "WAYMARK_MAIL_IN"],
  ] as const;

  /** Prepare the process, and start the server in it. */
  static async run(env: NodeJS.ProcessEnv): Promise<void> {
    const options = HomeAssistantStart.#options();
    for (const [option, variable] of HomeAssistantStart.#settings) {
      const value = options.get(option);
      if (typeof value === "string" && value !== "") {
        env[variable] = value;
      }
    }
    HomeAssistantStart.#giveUpRoot();
    await import("./main.ts");
  }

  /** What was filled in on the app's Configuration page. */
  static #options(): ReadonlyMap<string, unknown> {
    const options: unknown = JSON.parse(
      readFileSync(
        path.join(HomeAssistantStart.#dataDir, "options.json"),
        "utf8",
      ),
    );
    return new Map(
      typeof options === "object" && options !== null
        ? Object.entries(options)
        : [],
    );
  }

  /** Home Assistant gives the data folder to root, also after a restore; the server runs as someone else. */
  static #giveUpRoot(): void {
    const { getuid, initgroups, setgid, setuid } = process;
    if (
      getuid?.() !== 0 ||
      initgroups === undefined ||
      setgid === undefined ||
      setuid === undefined
    ) {
      return;
    }
    const id = HomeAssistantStart.#id;
    const dir = HomeAssistantStart.#dataDir;
    HomeAssistantStart.#takeOver(dir);
    chownSync(dir, id, id);
    initgroups(HomeAssistantStart.#account, id);
    setgid(id);
    setuid(id);
  }

  /** Give what is in a folder to the server's account. Links are not followed, so nothing outside is. */
  static #takeOver(dir: string): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        HomeAssistantStart.#takeOver(file);
      }
      lchownSync(file, HomeAssistantStart.#id, HomeAssistantStart.#id);
    }
  }
}

await HomeAssistantStart.run(process.env);
