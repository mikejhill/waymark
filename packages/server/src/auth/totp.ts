/** @file Codes from an authenticator app: time-based one-time passwords as RFC 6238 has them. */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Writes and reads bytes as base 32. */
export class Base32 {
  static readonly #alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

  /** Write bytes in base32, as authenticator apps read it. */
  static encode(bytes: Uint8Array): string {
    let bits = "";
    for (const byte of bytes) {
      bits += byte.toString(2).padStart(8, "0");
    }
    return Array.from(
      bits.match(/.{1,5}/g) ?? [],
      (group) => Base32.#alphabet[Number.parseInt(group.padEnd(5, "0"), 2)],
    ).join("");
  }

  /** Read base32 that `base32` wrote. */
  static decode(text: string): Buffer {
    const bits = Array.from(text, (char) =>
      Base32.#alphabet.indexOf(char).toString(2).padStart(5, "0"),
    ).join("");
    const bytes = bits.match(/.{8}/g) ?? [];
    return Buffer.from(bytes.map((byte) => Number.parseInt(byte, 2)));
  }
}

/** Makes and checks codes from an authenticator app. */
export class Totp {
  static readonly #stepSeconds = 30;
  static readonly #digits = 6;
  /** How many steps early or late a clock may be. */
  static readonly #slack = 1;

  /** A new secret for an authenticator app, of the 160 bits that RFC 4226 recommends. */
  static newSecret(): string {
    return Base32.encode(randomBytes(20));
  }

  /** The code that an authenticator app shows at a time. */
  static codeAt(secret: string, at: Date): string {
    return Totp.#codeOf(secret, Totp.#stepAt(at));
  }

  /** The step that a code is for, if it is about now; null when it is not right. */
  static stepOf(secret: string, code: string, at: Date): number | null {
    if (!/^\d{6}$/.test(code)) {
      return null;
    }
    const now = Totp.#stepAt(at);
    for (let step = now - Totp.#slack; step <= now + Totp.#slack; step++) {
      if (
        timingSafeEqual(
          Buffer.from(Totp.#codeOf(secret, step)),
          Buffer.from(code),
        )
      ) {
        return step;
      }
    }
    return null;
  }

  /** The address that opens an authenticator app with a secret, also inside a QR code. */
  static address(name: string, secret: string): string {
    return `otpauth://totp/Waymark:${encodeURIComponent(name)}?secret=${secret}&issuer=Waymark`;
  }

  /** Which step a time is in. */
  static #stepAt(at: Date): number {
    return Math.floor(at.getTime() / 1000 / Totp.#stepSeconds);
  }

  /** The code of one step. */
  static #codeOf(secret: string, step: number): string {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const mac = createHmac("sha1", Base32.decode(secret))
      .update(counter)
      .digest();
    const offset = mac.readUInt8(mac.length - 1) & 0xf;
    const number = mac.readUInt32BE(offset) & 0x7fffffff;
    return String(number % 10 ** Totp.#digits).padStart(Totp.#digits, "0");
  }
}
