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

/** Makes the addresses that turn email into tasks, and finds them in email. */
export class MailAddresses {
  /** Characters that survive any mail program, with none that look alike. */
  static readonly #alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  static readonly #secretLength = 20;

  /** A new secret of 100 random bits, in lowercase because mail servers may ignore case. */
  static newSecret(): string {
    return Array.from(
      randomBytes(MailAddresses.#secretLength),
      (byte) => MailAddresses.#alphabet[byte % MailAddresses.#alphabet.length],
    ).join("");
  }

  /** The address with a secret, given where it goes as `tasks+*@example.com`. */
  static write(pattern: string, secret: string): string {
    return pattern.split("*").join(secret);
  }

  /** The secrets in a message's recipient headers. */
  static secretsIn(pattern: string, headers: string): Set<string> {
    const [before = "", after = ""] = pattern.toLowerCase().split("*");
    const text = headers.toLowerCase();
    const secrets = new Set<string>();
    for (
      let at = text.indexOf(after);
      at !== -1;
      at = text.indexOf(after, at + 1)
    ) {
      const start = at - MailAddresses.#secretLength;
      if (start >= before.length && text.slice(0, start).endsWith(before)) {
        secrets.add(text.slice(start, at));
      }
    }
    return secrets;
  }
}
