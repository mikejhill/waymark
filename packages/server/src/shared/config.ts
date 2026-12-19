/** @file Server configuration decoded from environment variables. */

import path from "node:path";

import { AppError } from "@waymark/core";

/** Decoded server settings. */
export interface ServerConfig {
  readonly dataDir: string;
  readonly host: string;
  readonly port: number;
  /** Directory of the built web app, or null to serve the API only. */
  readonly webDir: string | null;
  /** Mark session cookies `Secure`; set when the server is reached over HTTPS. */
  readonly secureCookies: boolean;
  /** Believe the proxy in front of the server about where requests come from. */
  readonly behindProxy: boolean;
  /** Where people reach this server, or null: used in links and as the contact for push services. */
  readonly publicUrl: string | null;
  /** The mail server for reminders, or null to send no email. */
  readonly smtp: { readonly url: string; readonly from: string } | null;
  /** The mailbox tasks are read from and what its addresses look like, or null to read none. */
  readonly inbound: { readonly url: string; readonly pattern: string } | null;
  /** Where daily backups go, and how many to keep; 0 keeps none. */
  readonly backups: { readonly dir: string; readonly keep: number };
}

/** A configuration value is missing or malformed. */
export class ConfigError extends AppError {}

/** Read a boolean variable. */
function readBoolean(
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

/** Read a TCP port. */
function readPort(value: string | undefined): number {
  const port = Number(value ?? "8080");
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new ConfigError(
      `WAYMARK_PORT must be a port number, not "${value ?? ""}"`,
    );
  }
  return port;
}

/** Read how many backups to keep. */
function readKeep(value: string | undefined): number {
  const keep = value === undefined || value === "" ? 7 : Number(value);
  if (!Number.isInteger(keep) || keep < 0 || keep > 365) {
    throw new ConfigError(
      `WAYMARK_BACKUP_KEEP must be a number from 0 to 365, not "${value ?? ""}"`,
    );
  }
  return keep;
}

/** Read an optional https or http address, without a trailing slash. */
function readUrl(name: string, value: string | undefined): string | null {
  if (value === undefined || value === "") {
    return null;
  }
  if (!URL.canParse(value) || !/^https?:$/.test(new URL(value).protocol)) {
    throw new ConfigError(`${name} must be a web address, not "${value}"`);
  }
  return value.replace(/\/$/, "");
}

/** Read the mail server and sender, which are set together. */
function readSmtp(
  url: string | undefined,
  from: string | undefined,
): ServerConfig["smtp"] {
  if ((url ?? "") === "" && (from ?? "") === "") {
    return null;
  }
  if (url === undefined || !/^smtps?:\/\/./.test(url) || !URL.canParse(url)) {
    // The address may hold a password, so it is never repeated.
    throw new ConfigError(
      "WAYMARK_SMTP_URL must look like smtps://user:password@mail.example.com",
    );
  }
  if (!from?.includes("@")) {
    throw new ConfigError(
      "WAYMARK_MAIL_FROM must be the address email comes from",
    );
  }
  return { url, from };
}

/** Read the mailbox to take tasks from and its addresses, which are set together. */
function readInbound(
  url: string | undefined,
  pattern: string | undefined,
): ServerConfig["inbound"] {
  if (`${url ?? ""}${pattern ?? ""}` === "") {
    return null;
  }
  if (url === undefined || !/^imaps?:\/\/./.test(url) || !URL.canParse(url)) {
    // The address may hold a password, so it is never repeated.
    throw new ConfigError(
      "WAYMARK_IMAP_URL must look like imaps://user:password@mail.example.com",
    );
  }
  if (pattern === undefined || !/^[^@*\s]*\*[^@*\s]*@[^@*\s]+$/.test(pattern)) {
    throw new ConfigError(
      "WAYMARK_MAIL_IN must be an address with a star where its secret goes, such as tasks+*@example.com",
    );
  }
  return { url, pattern };
}

/**
 * Decode settings from the environment.
 * @throws ConfigError naming the variable that is wrong.
 */
export function loadConfig(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string,
): ServerConfig {
  const webDir = env["WAYMARK_WEB_DIR"];
  const dataDir = path.resolve(cwd, env["WAYMARK_DATA_DIR"] ?? "data");
  const backupDir = env["WAYMARK_BACKUP_DIR"] ?? "";
  return {
    dataDir,
    host: env["WAYMARK_HOST"] ?? "0.0.0.0",
    port: readPort(env["WAYMARK_PORT"]),
    webDir:
      webDir === undefined || webDir === "" ? null : path.resolve(cwd, webDir),
    secureCookies: readBoolean(
      "WAYMARK_SECURE_COOKIES",
      env["WAYMARK_SECURE_COOKIES"],
      false,
    ),
    behindProxy: readBoolean(
      "WAYMARK_BEHIND_PROXY",
      env["WAYMARK_BEHIND_PROXY"],
      false,
    ),
    publicUrl: readUrl("WAYMARK_PUBLIC_URL", env["WAYMARK_PUBLIC_URL"]),
    smtp: readSmtp(env["WAYMARK_SMTP_URL"], env["WAYMARK_MAIL_FROM"]),
    inbound: readInbound(env["WAYMARK_IMAP_URL"], env["WAYMARK_MAIL_IN"]),
    backups: {
      dir:
        backupDir === ""
          ? path.join(dataDir, "backups")
          : path.resolve(cwd, backupDir),
      keep: readKeep(env["WAYMARK_BACKUP_KEEP"]),
    },
  };
}
