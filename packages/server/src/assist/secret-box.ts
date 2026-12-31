/** @file Keeps secrets of other services encrypted, with a key that is not in the database. */

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { HttpError } from "../shared/errors.ts";

/** Encrypts secrets, so that a copy of the database alone gives none away. */
export class SecretBox {
  static readonly #cipher = "aes-256-gcm";
  static readonly #keyBytes = 32;
  static readonly #nonceBytes = 12;
  static readonly #tagBytes = 16;

  readonly #file: string;
  #key: Buffer | null = null;

  /**
   * Use the key of a server.
   * @param dataDir - Where the key is kept, in a file of its own, once there is a secret.
   */
  constructor(dataDir: string) {
    this.#file = path.join(dataDir, "secrets.key");
  }

  /**
   * Encrypt a secret for its owner.
   * @throws HttpError when there is a key that cannot be read.
   */
  seal(secret: string, owner: string): string {
    const nonce = randomBytes(SecretBox.#nonceBytes);
    const cipher = createCipheriv(
      SecretBox.#cipher,
      this.#readKey() ?? this.#makeKey(),
      nonce,
    ).setAAD(Buffer.from(owner));
    const text = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), text]).toString("base64");
  }

  /**
   * Decrypt an owner's secret; null when the key is not the one it was encrypted with.
   * @throws HttpError when there is a key that cannot be read.
   */
  open(sealed: string, owner: string): string | null {
    const key = this.#readKey();
    if (key === null) {
      return null;
    }
    const bytes = Buffer.from(sealed, "base64");
    const start = SecretBox.#nonceBytes + SecretBox.#tagBytes;
    try {
      const decipher = createDecipheriv(
        SecretBox.#cipher,
        key,
        bytes.subarray(0, SecretBox.#nonceBytes),
        { authTagLength: SecretBox.#tagBytes },
      )
        .setAAD(Buffer.from(owner))
        .setAuthTag(bytes.subarray(SecretBox.#nonceBytes, start));
      return Buffer.concat([
        decipher.update(bytes.subarray(start)),
        decipher.final(),
      ]).toString("utf8");
    } catch {
      return null;
    }
  }

  /** The key, or null while there is none. One that cannot be read is not replaced: it opens what is there. */
  #readKey(): Buffer | null {
    if (this.#key === null) {
      let text: string;
      try {
        text = readFileSync(this.#file, "utf8");
      } catch (error: unknown) {
        if (
          error instanceof Error &&
          "code" in error &&
          error.code === "ENOENT"
        ) {
          return null;
        }
        throw SecretBox.#unreadable();
      }
      const key = Buffer.from(text, "base64");
      if (key.length !== SecretBox.#keyBytes) {
        throw SecretBox.#unreadable();
      }
      this.#key = key;
    }
    return this.#key;
  }

  /** What to say of a key that is there and cannot be used. */
  static #unreadable(): HttpError {
    return new HttpError(
      502,
      "unavailable",
      "The server cannot read its file secrets.key. Its owner can restore the file, or delete it and give the API keys again.",
    );
  }

  /** Make a key that only the server's own user can read. */
  #makeKey(): Buffer {
    const key = randomBytes(SecretBox.#keyBytes);
    mkdirSync(path.dirname(this.#file), { recursive: true, mode: 0o700 });
    writeFileSync(this.#file, key.toString("base64"), {
      mode: 0o600,
      flag: "wx",
    });
    this.#key = key;
    return key;
  }
}
