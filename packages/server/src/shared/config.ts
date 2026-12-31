/** @file Server configuration decoded from environment variables. */

import { isIP } from "node:net";
import path from "node:path";

import { AppError } from "@waymark/core";

import { MailAddress } from "./mail-address.ts";

/** Where the certificate comes from: the owner's own files, or one Waymark makes for these names. */
export type TlsSettings =
  | { readonly kind: "files"; readonly cert: string; readonly key: string }
  | {
      readonly kind: "made";
      readonly dir: string;
      readonly names: readonly string[];
    };

/** How to send email. */
export interface SmtpSettings {
  /** `smtp://` or `smtps://`, with the user and password if the server needs them. */
  readonly url: string;
  /** The address messages come from. */
  readonly from: string;
  /** Send even when the server offers no encryption. */
  readonly allowPlain: boolean;
}

/** How to read email. */
export interface InboundSettings {
  /** `imap://` or `imaps://`, with the user and password. */
  readonly url: string;
  /** What the addresses for tasks look like. */
  readonly pattern: string;
  /** Sign in even when the server offers no encryption. */
  readonly allowPlain: boolean;
}

/** A port of its own for the API, as only Home Assistant's proxy gets to the main one. */
export interface ApiPortSettings {
  readonly port: number;
  readonly tls: TlsSettings;
}

/** Decoded server settings. */
export interface ServerConfig {
  readonly dataDir: string;
  readonly host: string;
  readonly port: number;
  /** Directory of the built web app, or null to serve the API only. */
  readonly webDir: string | null;
  /** How to serve HTTPS, or null for plain HTTP, which has to be asked for. */
  readonly tls: TlsSettings | null;
  /** Mark session cookies `Secure`, so browsers send them only over HTTPS. */
  readonly secureCookies: boolean;
  /** Believe the proxy in front of the server about where requests come from. */
  readonly behindProxy: boolean;
  /** Set when Home Assistant signs people in: the only address requests may come from. */
  readonly homeAssistantProxy: string | null;
  /** Where to serve the API alone inside Home Assistant, or null when it is only where the rest is. */
  readonly api: ApiPortSettings | null;
  /** Where people reach this server, or null: used in links and as the contact for push services. */
  readonly publicUrl: string | null;
  /** The mail server for reminders, or null to send no email. */
  readonly smtp: SmtpSettings | null;
  /** The mailbox tasks are read from and what its addresses look like, or null to read none. */
  readonly inbound: InboundSettings | null;
  /** Where daily backups go, and how many to keep; 0 keeps none. */
  readonly backups: { readonly dir: string; readonly keep: number };
}

/** A configuration value is missing or malformed. */
export class ConfigError extends AppError {}

/** Reads the configuration from the environment. */
export class ConfigReader {
  /** The port for HTTPS, unless another is set. */
  static readonly #httpsPort = 8443;
  /** The port for plain HTTP, unless another is set. */
  static readonly #plainPort = 8080;
  /** More names than this make a certificate that some programs refuse for its size. */
  static readonly #maxNames = 100;

  /**
   * Decode settings from the environment.
   * @throws ConfigError naming the variable that is wrong.
   */
  static read(
    env: Readonly<Record<string, string | undefined>>,
    cwd: string,
  ): ServerConfig {
    const webDir = env["WAYMARK_WEB_DIR"];
    const dataDir = path.resolve(cwd, env["WAYMARK_DATA_DIR"] ?? "data");
    const backupDir = env["WAYMARK_BACKUP_DIR"] ?? "";
    const tls = ConfigReader.#readTls(env, cwd, dataDir);
    const port = ConfigReader.#readPort(
      "WAYMARK_PORT",
      env["WAYMARK_PORT"],
      tls === null ? ConfigReader.#plainPort : ConfigReader.#httpsPort,
    );
    return {
      dataDir,
      host: env["WAYMARK_HOST"] ?? "0.0.0.0",
      port,
      webDir:
        webDir === undefined || webDir === ""
          ? null
          : path.resolve(cwd, webDir),
      tls,
      // Where Waymark itself serves HTTPS there is nothing to choose.
      secureCookies:
        ConfigReader.#readBoolean(
          "WAYMARK_SECURE_COOKIES",
          env["WAYMARK_SECURE_COOKIES"],
          false,
        ) || tls !== null,
      behindProxy: ConfigReader.#readBoolean(
        "WAYMARK_BEHIND_PROXY",
        env["WAYMARK_BEHIND_PROXY"],
        false,
      ),
      homeAssistantProxy: ConfigReader.#readHomeAssistant(
        env["WAYMARK_HOME_ASSISTANT"],
        tls,
      ),
      api: ConfigReader.#readApi(env, cwd, dataDir, port),
      publicUrl: ConfigReader.#readUrl(
        "WAYMARK_PUBLIC_URL",
        env["WAYMARK_PUBLIC_URL"],
      ),
      smtp: ConfigReader.#readSmtp(
        env["WAYMARK_SMTP_URL"],
        env["WAYMARK_MAIL_FROM"],
        env["WAYMARK_PLAIN_SMTP"],
      ),
      inbound: ConfigReader.#readInbound(
        env["WAYMARK_IMAP_URL"],
        env["WAYMARK_MAIL_IN"],
        env["WAYMARK_PLAIN_IMAP"],
      ),
      backups: {
        dir:
          backupDir === ""
            ? path.join(dataDir, "backups")
            : path.resolve(cwd, backupDir),
        keep: ConfigReader.#readKeep(env["WAYMARK_BACKUP_KEEP"]),
      },
    };
  }

  /** Read the address of Home Assistant's proxy, which speaks plain HTTP. */
  static #readHomeAssistant(
    value: string | undefined,
    tls: TlsSettings | null,
  ): string | null {
    if (value === undefined || value === "") {
      return null;
    }
    if (isIP(value) === 0) {
      throw new ConfigError(
        `WAYMARK_HOME_ASSISTANT must be the IP address of Home Assistant's proxy, not "${value}"`,
      );
    }
    if (tls !== null) {
      throw new ConfigError(
        "WAYMARK_HOME_ASSISTANT needs WAYMARK_PLAIN_HTTP to be true",
      );
    }
    return value;
  }

  /** Read the API's own port, which has a certificate that Waymark makes, unless files are named. */
  static #readApi(
    env: Readonly<Record<string, string | undefined>>,
    cwd: string,
    dataDir: string,
    mainPort: number,
  ): ApiPortSettings | null {
    const value = env["WAYMARK_API_PORT"];
    if (value === undefined || value === "") {
      return null;
    }
    if ((env["WAYMARK_HOME_ASSISTANT"] ?? "") === "") {
      throw new ConfigError(
        "WAYMARK_API_PORT needs WAYMARK_HOME_ASSISTANT; without it, the API is at WAYMARK_PORT",
      );
    }
    const port = ConfigReader.#readPort("WAYMARK_API_PORT", value, 0);
    if (port === mainPort) {
      throw new ConfigError(
        "WAYMARK_API_PORT must be another port than WAYMARK_PORT",
      );
    }
    const files = ConfigReader.#readFiles(env, "WAYMARK_API_TLS", cwd);
    return { port, tls: files ?? ConfigReader.#madeTls(env, dataDir) };
  }

  /** A certificate that Waymark makes, for the names that were asked for. */
  static #madeTls(
    env: Readonly<Record<string, string | undefined>>,
    dataDir: string,
  ): TlsSettings {
    return {
      kind: "made",
      dir: path.join(dataDir, "tls"),
      names: ConfigReader.#readNames(env["WAYMARK_TLS_NAMES"]),
    };
  }

  /** Read a boolean variable. */
  static #readBoolean(
    name: string,
    value: string | undefined,
    fallback: boolean,
  ): boolean {
    if (value === undefined || value === "") {
      return fallback;
    }
    if (value === "true" || value === "1") {
      return true;
    }
    if (value === "false" || value === "0") {
      return false;
    }
    throw new ConfigError(`${name} must be true or false, not "${value}"`);
  }

  /** Read a TCP port, or take the usual one. */
  static #readPort(
    name: string,
    value: string | undefined,
    usual: number,
  ): number {
    const port = value === undefined || value === "" ? usual : Number(value);
    if (!Number.isInteger(port) || port < 1 || port > 65_535) {
      throw new ConfigError(
        `${name} must be a port number, not "${value ?? ""}"`,
      );
    }
    return port;
  }

  /** Read how many backups to keep. */
  static #readKeep(value: string | undefined): number {
    const keep = value === undefined || value === "" ? 7 : Number(value);
    if (!Number.isInteger(keep) || keep < 0 || keep > 365) {
      throw new ConfigError(
        `WAYMARK_BACKUP_KEEP must be a number from 0 to 365, not "${value ?? ""}"`,
      );
    }
    return keep;
  }

  /** Read an optional https or http address, without a trailing slash. */
  static #readUrl(name: string, value: string | undefined): string | null {
    if (value === undefined || value === "") {
      return null;
    }
    if (!URL.canParse(value) || !/^https?:$/.test(new URL(value).protocol)) {
      throw new ConfigError(`${name} must be a web address, not "${value}"`);
    }
    return value.replace(/\/$/, "");
  }

  /** Read the other names the certificate is for. */
  static #readNames(value: string | undefined): string[] {
    const names = (value ?? "")
      .split(",")
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name !== "");
    const wrong = names.find(
      (name) =>
        // An address with a zone, such as fe80::1%eth0, means something on one device only.
        name.includes("%") ||
        (isIP(name) === 0 && !/^(?:\*\.)?[a-z0-9.-]{1,253}$/.test(name)),
    );
    if (wrong !== undefined) {
      throw new ConfigError(
        `WAYMARK_TLS_NAMES must be host names or IP addresses with commas between them, not "${wrong}"`,
      );
    }
    if (names.length > ConfigReader.#maxNames) {
      throw new ConfigError(
        `WAYMARK_TLS_NAMES can hold ${String(ConfigReader.#maxNames)} names at most`,
      );
    }
    return names;
  }

  /** Read how to serve HTTPS; without a word about it, with a certificate made for the purpose. */
  static #readTls(
    env: Readonly<Record<string, string | undefined>>,
    cwd: string,
    dataDir: string,
  ): TlsSettings | null {
    const files = ConfigReader.#readFiles(env, "WAYMARK_TLS", cwd);
    const plain = ConfigReader.#readBoolean(
      "WAYMARK_PLAIN_HTTP",
      env["WAYMARK_PLAIN_HTTP"],
      false,
    );
    if (plain && files !== null) {
      throw new ConfigError(
        "WAYMARK_PLAIN_HTTP cannot be true when WAYMARK_TLS_CERT is set",
      );
    }
    return plain ? null : (files ?? ConfigReader.#madeTls(env, dataDir));
  }

  /** Read which files hold the owner's own certificate and key, or null when none are named. */
  static #readFiles(
    env: Readonly<Record<string, string | undefined>>,
    prefix: "WAYMARK_TLS" | "WAYMARK_API_TLS",
    cwd: string,
  ): TlsSettings | null {
    const cert = env[`${prefix}_CERT`] ?? "";
    const key = env[`${prefix}_KEY`] ?? "";
    if ((cert === "") !== (key === "")) {
      throw new ConfigError(
        `${prefix}_CERT and ${prefix}_KEY must be set together`,
      );
    }
    return cert === ""
      ? null
      : {
          kind: "files",
          cert: path.resolve(cwd, cert),
          key: path.resolve(cwd, key),
        };
  }

  /** Read the mail server and sender, which are set together. */
  static #readSmtp(
    url: string | undefined,
    from: string | undefined,
    plain: string | undefined,
  ): SmtpSettings | null {
    const allowPlain = ConfigReader.#readBoolean(
      "WAYMARK_PLAIN_SMTP",
      plain,
      false,
    );
    if ((url ?? "") === "" && (from ?? "") === "") {
      return null;
    }
    if (url === undefined || !/^smtps?:\/\/./.test(url) || !URL.canParse(url)) {
      // The address may hold a password, so it is never repeated.
      throw new ConfigError(
        "WAYMARK_SMTP_URL must look like smtps://user:password@mail.example.com",
      );
    }
    if (from === undefined || MailAddress.read(from) === null) {
      throw new ConfigError(
        "WAYMARK_MAIL_FROM must be the address email comes from, like waymark@example.com or Waymark <waymark@example.com>",
      );
    }
    return { url, from, allowPlain };
  }

  /** Read the mailbox to take tasks from and its addresses, which are set together. */
  static #readInbound(
    url: string | undefined,
    pattern: string | undefined,
    plain: string | undefined,
  ): InboundSettings | null {
    const allowPlain = ConfigReader.#readBoolean(
      "WAYMARK_PLAIN_IMAP",
      plain,
      false,
    );
    if (`${url ?? ""}${pattern ?? ""}` === "") {
      return null;
    }
    if (url === undefined || !/^imaps?:\/\/./.test(url) || !URL.canParse(url)) {
      // The address may hold a password, so it is never repeated.
      throw new ConfigError(
        "WAYMARK_IMAP_URL must look like imaps://user:password@mail.example.com",
      );
    }
    if (
      pattern === undefined ||
      !/^[^@*\s]*\*[^@*\s]*@[^@*\s]+$/.test(pattern)
    ) {
      throw new ConfigError(
        "WAYMARK_MAIL_IN must be an address with a star where its secret goes, such as tasks+*@example.com",
      );
    }
    return { url, pattern, allowPlain };
  }
}
