/** @file Secrets handed to people in cookies and links; the server stores only their hash. */

import { createHash, randomBytes } from "node:crypto";

/** Makes secrets, and hashes them for keeping. */
export class Secrets {
  /** A new secret of 256 random bits, safe to put in an address. */
  static create(): string {
    return randomBytes(32).toString("base64url");
  }

  /** Hash a secret for storage. It is random, so a fast hash is enough. */
  static hash(secret: string): string {
    return createHash("sha256").update(secret).digest("base64url");
  }
}
