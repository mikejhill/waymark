/** @file Codes from an authenticator app: time-based one-time passwords as RFC 6238 has them. */

import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const STEP_SECONDS = 30;
const DIGITS = 6;
/** How many steps early or late a clock may be. */
const SLACK = 1;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Write bytes in base32, as authenticator apps read it. */
export function base32(bytes: Uint8Array): string {
  let bits = "";
  for (const byte of bytes) {
    bits += byte.toString(2).padStart(8, "0");
  }
  return Array.from(
    bits.match(/.{1,5}/g) ?? [],
    (group) => BASE32[Number.parseInt(group.padEnd(5, "0"), 2)],
  ).join("");
}

/** Read base32 that `base32` wrote. */
function fromBase32(text: string): Buffer {
  const bits = Array.from(text, (char) =>
    BASE32.indexOf(char).toString(2).padStart(5, "0"),
  ).join("");
  const bytes = bits.match(/.{8}/g) ?? [];
  return Buffer.from(bytes.map((byte) => Number.parseInt(byte, 2)));
}

/** A new secret for an authenticator app, of the 160 bits that RFC 4226 recommends. */
export function newTotpSecret(): string {
  return base32(randomBytes(20));
}

/** Which step a time is in. */
function stepAt(at: Date): number {
  return Math.floor(at.getTime() / 1000 / STEP_SECONDS);
}

/** The code of one step. */
function codeOf(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", fromBase32(secret)).update(counter).digest();
  const offset = mac.readUInt8(mac.length - 1) & 0xf;
  const number = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(number % 10 ** DIGITS).padStart(DIGITS, "0");
}

/** The code that an authenticator app shows at a time. */
export function totp(secret: string, at: Date): string {
  return codeOf(secret, stepAt(at));
}

/** The step that a code is for, if it is about now; null when it is not right. */
export function stepOf(secret: string, code: string, at: Date): number | null {
  if (!/^\d{6}$/.test(code)) {
    return null;
  }
  const now = stepAt(at);
  for (let step = now - SLACK; step <= now + SLACK; step++) {
    if (timingSafeEqual(Buffer.from(codeOf(secret, step)), Buffer.from(code))) {
      return step;
    }
  }
  return null;
}

/** The address that opens an authenticator app with a secret, also inside a QR code. */
export function totpAddress(name: string, secret: string): string {
  return `otpauth://totp/Waymark:${encodeURIComponent(name)}?secret=${secret}&issuer=Waymark`;
}
