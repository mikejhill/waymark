/** @file Addresses that turn email into tasks: one mailbox, with a secret in each address. */

import { randomBytes } from "node:crypto";

/** Headers in which mail servers say who a message is for, Bcc and forwards included. */
export const RECIPIENT_HEADERS: readonly string[] = [
  "to",
  "cc",
  "delivered-to",
  "envelope-to",
  "x-original-to",
  "x-forwarded-to",
];

/** Characters that survive any mail program, with none that look alike. */
const ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789";
const SECRET_LENGTH = 20;

/** A new secret of 100 random bits, in lowercase because mail servers may ignore case. */
export function newMailSecret(): string {
  return Array.from(
    randomBytes(SECRET_LENGTH),
    (byte) => ALPHABET[byte % ALPHABET.length],
  ).join("");
}

/** The address with a secret, given where it goes as `tasks+*@example.com`. */
export function addressWith(pattern: string, secret: string): string {
  return pattern.split("*").join(secret);
}

/** The secrets in a message's recipient headers. */
export function secretsIn(pattern: string, headers: string): Set<string> {
  const [before = "", after = ""] = pattern.toLowerCase().split("*");
  const text = headers.toLowerCase();
  const secrets = new Set<string>();
  for (
    let at = text.indexOf(after);
    at !== -1;
    at = text.indexOf(after, at + 1)
  ) {
    const start = at - SECRET_LENGTH;
    if (start >= before.length && text.slice(0, start).endsWith(before)) {
      secrets.add(text.slice(start, at));
    }
  }
  return secrets;
}
