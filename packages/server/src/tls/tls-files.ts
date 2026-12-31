/** @file Where the server's certificate comes from: files the owner names, or one Waymark makes and renews by itself. */

import { createHash, X509Certificate } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import path from "node:path";

import { AppError } from "@waymark/core";

import type { Clock } from "../shared/clock.ts";
import type { TlsSettings } from "../shared/config.ts";
import { Certificates, type KeyPair } from "./certificate.ts";

/** The certificate cannot be read. */
export class TlsError extends AppError {}

/** A certificate with its key, and whether it was made just now. */
export interface LoadedPair extends KeyPair {
  readonly made: boolean;
}

/** The server's certificate and key on disk. */
export class TlsFiles {
  /** A made certificate is replaced when it has less than this left. */
  static readonly #renewMs = 30 * 24 * 60 * 60 * 1000;
  /** What every made certificate is for, whatever else the owner asks for. */
  static readonly #localNames = ["localhost", "127.0.0.1", "::1"] as const;

  readonly #settings: TlsSettings;
  readonly #clock: Clock;

  constructor(settings: TlsSettings, clock: Clock) {
    this.#settings = settings;
    this.#clock = clock;
  }

  /** The file that holds the certificate: what a device is told to trust. */
  get certFile(): string {
    return this.#settings.kind === "files"
      ? this.#settings.cert
      : path.join(this.#settings.dir, "waymark.crt");
  }

  /** The file that holds the private key. */
  get #keyFile(): string {
    return this.#settings.kind === "files"
      ? this.#settings.key
      : path.join(this.#settings.dir, "waymark.key");
  }

  /**
   * Read the certificate, first making one where Waymark looks after it and there is none that serves.
   * @throws TlsError when the owner's own files cannot be read or cannot serve.
   */
  load(): LoadedPair {
    const settings = this.#settings;
    if (settings.kind === "files") {
      const pair = this.#read();
      const problem = Certificates.whyNot(pair, this.#clock.now());
      if (problem !== null) {
        throw new TlsError(`The certificate ${this.certFile} ${problem}`);
      }
      return { ...pair, made: false };
    }
    const names = [...TlsFiles.#localNames, ...settings.names];
    return (
      this.#current(names) ??
      // The server and the web app's dev server may both find none and start at the same time.
      Turns.take(
        settings.dir,
        () => this.#current(names) ?? this.#make(settings.dir, names),
      )
    );
  }

  /**
   * The fingerprint of the certificate Waymark made, or null when there is none. Only the listener
   * makes a new one, and serves it at once, so this is the one a program meets.
   */
  madeFingerprint(): string | null {
    return this.#settings.kind === "made" && existsSync(this.certFile)
      ? TlsFiles.fingerprint(readFileSync(this.certFile, "utf8"))
      : null;
  }

  /** The names that the owner's own certificate is for; none for one Waymark made, or when it cannot be read. */
  ownNames(): string[] {
    if (this.#settings.kind === "made") {
      return [];
    }
    let subjectAltName = "";
    try {
      ({ subjectAltName = "" } = new X509Certificate(
        readFileSync(this.certFile),
      ));
    } catch {
      // A renewal may be half written, while the listener still serves the one before.
    }
    return [...subjectAltName.matchAll(/DNS:([\w*.-]+)/g)].map(
      ([, name = ""]) => name.toLowerCase(),
    );
  }

  /** A certificate's SHA-256 fingerprint, as browsers show it. */
  static fingerprint(cert: string): string {
    return createHash("sha256")
      .update(new X509Certificate(cert).raw)
      .digest("hex")
      .toUpperCase()
      .replace(/..(?=.)/g, "$&:");
  }

  /** The certificate there is, if it serves for these names. */
  #current(names: readonly string[]): LoadedPair | null {
    if (!existsSync(this.certFile) || !existsSync(this.#keyFile)) {
      return null;
    }
    const pair = this.#read();
    const now = this.#clock.now();
    return Certificates.stillServes(
      pair,
      names,
      now,
      new Date(now.getTime() + TlsFiles.#renewMs),
    )
      ? { ...pair, made: false }
      : null;
  }

  /** Make a new one and keep it. */
  #make(dir: string, names: readonly string[]): LoadedPair {
    // This computer's name goes in too, but is not asked for later: a container gets a new one
    // each time, and a new certificate would have to be trusted again.
    const pair = Certificates.selfSigned(
      [...new Set([...names, ...TlsFiles.#ownName()])],
      this.#clock.now(),
    );
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    TlsFiles.#replace(this.#keyFile, pair.key, 0o600);
    TlsFiles.#replace(this.certFile, pair.cert, 0o644);
    return { ...pair, made: true };
  }

  /** Read both files. */
  #read(): KeyPair {
    try {
      return {
        cert: readFileSync(this.certFile, "utf8"),
        key: readFileSync(this.#keyFile, "utf8"),
      };
    } catch (error) {
      throw new TlsError(
        `Cannot read the certificate ${this.certFile} and its key`,
        { cause: error },
      );
    }
  }

  /** This computer's name, if it can stand in a certificate. */
  static #ownName(): string[] {
    const name = hostname().toLowerCase();
    return /^[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){0,8}$/.test(name)
      ? [name]
      : [];
  }

  /** Write a file so that a crash leaves the old one or the new one, never half of it. */
  static #replace(file: string, text: string, mode: number): void {
    writeFileSync(`${file}.new`, text, { mode });
    renameSync(`${file}.new`, file);
  }
}

/** Lets one process at a time work in a folder. */
class Turns {
  /** Making one takes milliseconds: after this long, whoever had the turn was stopped. */
  static readonly #leftBehindMs = 30 * 1000;

  /** Do something while no other Waymark process does it: whoever makes the folder goes first. */
  static take<T>(dir: string, action: () => T): T {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const turn = path.join(dir, "making");
    const start = Date.now();
    for (;;) {
      try {
        mkdirSync(turn);
        break;
      } catch (error) {
        if (Date.now() - start > 2 * Turns.#leftBehindMs) {
          throw new TlsError(`Cannot write a certificate to ${dir}`, {
            cause: error,
          });
        }
        if (Turns.#ageOf(turn) > Turns.#leftBehindMs) {
          rmSync(turn, { recursive: true, force: true });
        } else {
          Turns.#pause(50);
        }
      }
    }
    try {
      return action();
    } finally {
      rmSync(turn, { recursive: true, force: true });
    }
  }

  /** Wait without doing anything else; only used while starting, or once in two years. */
  static #pause(ms: number): void {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  }

  /** How long ago a folder was made, or 0 when it is gone. */
  static #ageOf(folder: string): number {
    const found = statSync(folder, { throwIfNoEntry: false });
    return found === undefined ? 0 : Date.now() - found.mtimeMs;
  }
}
