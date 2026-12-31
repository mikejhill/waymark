/** @file Starts the server as a Home Assistant app: takes the app's options, and gives up root. */

import {
  chownSync,
  lchownSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { SystemClock } from "./shared/clock.ts";
import { Logger } from "./shared/logger.ts";
import { TlsFiles } from "./tls/index.ts";

/** Where a certificate and its key are. */
interface CertificateFiles {
  readonly cert: string;
  readonly key: string;
}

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
    const files = HomeAssistantStart.#copyCertificate(options);
    HomeAssistantStart.#giveUpRoot();
    if (files !== null) {
      HomeAssistantStart.#useCertificate(files, env);
    }
    await import("./main.ts");
  }

  /**
   * Copy the certificate that was chosen for the API to where the server may read it: Home Assistant
   * keeps its key for root. The copy ends with the container, so no backup holds the key.
   */
  static #copyCertificate(
    options: ReadonlyMap<string, unknown>,
  ): CertificateFiles | null {
    const cert = HomeAssistantStart.#fileName(options, "certfile");
    const key = HomeAssistantStart.#fileName(options, "keyfile");
    if (cert === "" && key === "") {
      return null;
    }
    try {
      const dir = mkdtempSync(path.join(tmpdir(), "api-tls-"));
      const files = {
        cert: path.join(dir, "cert"),
        key: path.join(dir, "key"),
      };
      for (const [name, file] of [
        [cert, files.cert],
        [key, files.key],
      ] as const) {
        const from = path.join("/ssl", name);
        writeFileSync(file, readFileSync(from), { mode: 0o600 });
        chownSync(file, HomeAssistantStart.#id, HomeAssistantStart.#id);
      }
      chownSync(dir, HomeAssistantStart.#id, HomeAssistantStart.#id);
      return files;
    } catch (error) {
      HomeAssistantStart.#refuse(error);
      return null;
    }
  }

  /** The file an option names in Home Assistant's folder: only the name counts, whatever the path. */
  static #fileName(
    options: ReadonlyMap<string, unknown>,
    option: string,
  ): string {
    const value = options.get(option);
    return typeof value === "string" ? path.basename(value) : "";
  }

  /** Serve the API with it, if it can serve: a certificate that ended must not keep people from their tasks. */
  static #useCertificate(
    { cert, key }: CertificateFiles,
    env: NodeJS.ProcessEnv,
  ): void {
    try {
      new TlsFiles({ kind: "files", cert, key }, new SystemClock()).load();
      env["WAYMARK_API_TLS_CERT"] = cert;
      env["WAYMARK_API_TLS_KEY"] = key;
    } catch (error) {
      HomeAssistantStart.#refuse(error);
    }
  }

  /** Say why the chosen certificate is not used. */
  static #refuse(error: unknown): void {
    new Logger(process.stderr).log(
      "error",
      "Cannot use the certificate chosen for the API, so Waymark uses its own",
      { error: error instanceof Error ? error.message : String(error) },
    );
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
