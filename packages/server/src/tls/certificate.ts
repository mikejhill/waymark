/** @file A self-signed certificate, written with Node's own cryptography (X.509 in DER, RFC 5280). */

import {
  createPrivateKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  X509Certificate,
} from "node:crypto";
import { isIP } from "node:net";

/** A certificate and its private key, both as PEM text. */
export interface KeyPair {
  readonly cert: string;
  readonly key: string;
}

/** The longest browsers accept for a certificate someone chose to trust. */
const VALID_DAYS = 825;

const DAY_MS = 24 * 60 * 60 * 1000;

const SEQUENCE = 0x30;
const SET = 0x31;
const OCTETS = 0x04;
const OBJECT_ID = 0x06;
const INTEGER = 0x02;
const BITS = 0x03;
const TRUE = Buffer.from([0x01, 0x01, 0xff]);

/** Object ids as they are encoded, without their tag and length. */
const OID = {
  ecdsaWithSha256: "2a8648ce3d040302",
  commonName: "550403",
  subjectKeyId: "551d0e",
  keyUsage: "551d0f",
  altName: "551d11",
  basicConstraints: "551d13",
  extendedKeyUsage: "551d25",
  serverAuth: "2b06010505070301",
} as const;

/** One DER element: its tag, its length, and what it holds. */
function der(tag: number, ...parts: readonly Uint8Array[]): Buffer {
  const body = Buffer.concat(parts);
  if (body.length < 0x80) {
    return Buffer.concat([Buffer.from([tag, body.length]), body]);
  }
  const digits = body.length.toString(16);
  const length = Buffer.from(
    digits.padStart(digits.length + (digits.length % 2), "0"),
    "hex",
  );
  return Buffer.concat([
    Buffer.from([tag, 0x80 | length.length]),
    length,
    body,
  ]);
}

/** An object id. */
function oid(name: keyof typeof OID): Buffer {
  return der(OBJECT_ID, Buffer.from(OID[name], "hex"));
}

/** A moment, in the short form up to 2049 and the long form after it. */
function time(at: Date): Buffer {
  const digits = `${at.toISOString().replace(/[-:T]/g, "").slice(0, 14)}Z`;
  return at.getUTCFullYear() < 2050
    ? der(0x17, Buffer.from(digits.slice(2)))
    : der(0x18, Buffer.from(digits));
}

/** An IP address as its 4 or 16 bytes. */
function ipBytes(address: string): Buffer {
  if (isIP(address) === 4) {
    return Buffer.from(address.split(".").map(Number));
  }
  // The URL parser writes every IPv6 address in the same short form.
  const short = new URL(`http://[${address}]`).hostname.slice(1, -1);
  const [head = "", tail] = short.split("::");
  const groups = (text: string): string[] =>
    text === "" ? [] : text.split(":");
  const start = groups(head);
  const end = groups(tail ?? "");
  const zeros = Array.from(
    { length: 8 - start.length - end.length },
    () => "0",
  );
  const all = [...start, ...zeros, ...end];
  return Buffer.from(
    all.map((group) => group.padStart(4, "0")).join(""),
    "hex",
  );
}

/** One extension. */
function extension(
  name: keyof typeof OID,
  critical: boolean,
  value: Uint8Array,
): Buffer {
  return der(
    SEQUENCE,
    oid(name),
    ...(critical ? [TRUE] : []),
    der(OCTETS, value),
  );
}

/** Wrap DER as PEM. */
function pem(label: string, bytes: Buffer): string {
  const lines = bytes.toString("base64").match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

/**
 * Make a certificate for these host names and addresses. It can only name this server: it is no
 * authority, so trusting it lets nobody vouch for other sites.
 */
export function selfSigned(names: readonly string[], now: Date): KeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("ec", {
    namedCurve: "P-256",
  });
  const algorithm = der(SEQUENCE, oid("ecdsaWithSha256"));
  const name = der(
    SEQUENCE,
    der(
      SET,
      der(SEQUENCE, oid("commonName"), der(0x0c, Buffer.from("Waymark"))),
    ),
  );
  // Positive, and never zero in front, as the encoding asks.
  const serial = randomBytes(16);
  serial[0] = 0x40 | ((serial[0] ?? 0) & 0x3f);
  const extensions = der(
    SEQUENCE,
    extension("basicConstraints", true, der(SEQUENCE)),
    // Only "digital signature".
    extension("keyUsage", true, der(BITS, Buffer.from([7, 0x80]))),
    extension("extendedKeyUsage", false, der(SEQUENCE, oid("serverAuth"))),
    // It tells this certificate apart from the one it replaces, which has the same name.
    extension("subjectKeyId", false, der(OCTETS, randomBytes(20))),
    extension(
      "altName",
      false,
      der(
        SEQUENCE,
        ...names.map((each) =>
          isIP(each) === 0
            ? der(0x82, Buffer.from(each, "ascii"))
            : der(0x87, ipBytes(each)),
        ),
      ),
    ),
  );
  const body = der(
    SEQUENCE,
    der(0xa0, der(INTEGER, Buffer.from([2]))),
    der(INTEGER, serial),
    algorithm,
    name,
    // An hour back, for a device whose clock is a little behind.
    der(
      SEQUENCE,
      time(new Date(now.getTime() - 60 * 60 * 1000)),
      time(new Date(now.getTime() + (VALID_DAYS - 1) * DAY_MS)),
    ),
    name,
    publicKey.export({ type: "spki", format: "der" }),
    der(0xa3, extensions),
  );
  const signature = sign("sha256", body, privateKey);
  return {
    cert: pem(
      "CERTIFICATE",
      der(SEQUENCE, body, algorithm, der(BITS, Buffer.from([0]), signature)),
    ),
    key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

/** Whether a certificate serves: for all these names, with this key, now and for some time yet. */
export function stillServes(
  pair: KeyPair,
  names: readonly string[],
  now: Date,
  until: Date,
): boolean {
  try {
    const parsed = new X509Certificate(pair.cert);
    return (
      parsed.validFromDate <= now &&
      parsed.validToDate > until &&
      names.every((name) =>
        isIP(name) === 0
          ? parsed.checkHost(name) !== undefined
          : parsed.checkIP(name) !== undefined,
      ) &&
      parsed.checkPrivateKey(createPrivateKey(pair.key))
    );
  } catch {
    // A file that is cut short or edited is replaced like one that has run out.
    return false;
  }
}

/** Why an owner's certificate cannot be served now, or null when it can; a renewal may be half written. */
export function whyNot(pair: KeyPair, now: Date): string | null {
  try {
    const parsed = new X509Certificate(pair.cert);
    if (!parsed.checkPrivateKey(createPrivateKey(pair.key))) {
      return "does not belong to its key";
    }
    return parsed.validFromDate > now ? "is not valid yet" : null;
  } catch {
    return "or its key is not complete PEM text";
  }
}
