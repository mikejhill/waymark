/** @file Secrets handed to people in cookies and links; the server stores only their hash. */

import { createHash, randomBytes } from "node:crypto";

/** A new secret of 256 random bits, safe to put in an address. */
export function newSecret(): string {
  return randomBytes(32).toString("base64url");
}

/** Hash a secret for storage. It is random, so a fast hash is enough. */
export function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("base64url");
}
