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

/** Writes the parts of a certificate as DER. */
class Der {
  /** One DER element: its tag, its length, and what it holds. */
  static value(tag: number, ...parts: readonly Uint8Array[]): Buffer {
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
  static oid(name: keyof typeof Certificates.oid): Buffer {
    return Der.value(
      Certificates.objectId,
      Buffer.from(Certificates.oid[name], "hex"),
    );
  }

  /** A moment, in the short form up to 2049 and the long form after it. */
  static time(at: Date): Buffer {
    const digits = `${at.toISOString().replace(/[-:T]/g, "").slice(0, 14)}Z`;
    return at.getUTCFullYear() < 2050
      ? Der.value(0x17, Buffer.from(digits.slice(2)))
      : Der.value(0x18, Buffer.from(digits));
  }

  /** An IP address as its 4 or 16 bytes. */
  static ipBytes(address: string): Buffer {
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
  static extension(
    name: keyof typeof Certificates.oid,
    critical: boolean,
    value: Uint8Array,
  ): Buffer {
    return Der.value(
      Certificates.sequence,
      Der.oid(name),
      ...(critical ? [Certificates.true] : []),
      Der.value(Certificates.octets, value),
    );
  }
}

/** Makes certificates, and tells whether one can be used. */
export class Certificates {
  /** The longest browsers accept for a certificate someone chose to trust. */
  static readonly #validDays = 825;
  static readonly #dayMs = 24 * 60 * 60 * 1000;
  static readonly sequence = 0x30;
  static readonly #set = 0x31;
  static readonly octets = 0x04;
  static readonly objectId = 0x06;
  static readonly #integer = 0x02;
  static readonly #bits = 0x03;
  static readonly true = Buffer.from([0x01, 0x01, 0xff]);
  /** Object ids as they are encoded, without their tag and length. */
  static readonly oid = {
    ecdsaWithSha256: "2a8648ce3d040302",
    commonName: "550403",
    subjectKeyId: "551d0e",
    keyUsage: "551d0f",
    altName: "551d11",
    basicConstraints: "551d13",
    extendedKeyUsage: "551d25",
    serverAuth: "2b06010505070301",
  } as const;

  /**
   * Make a certificate for these host names and addresses. It can only name this server: it is no
   * authority, so trusting it lets nobody vouch for other sites.
   */
  static selfSigned(names: readonly string[], now: Date): KeyPair {
    const { publicKey, privateKey } = generateKeyPairSync("ec", {
      namedCurve: "P-256",
    });
    const algorithm = Der.value(
      Certificates.sequence,
      Der.oid("ecdsaWithSha256"),
    );
    const name = Der.value(
      Certificates.sequence,
      Der.value(
        Certificates.#set,
        Der.value(
          Certificates.sequence,
          Der.oid("commonName"),
          Der.value(0x0c, Buffer.from("Waymark")),
        ),
      ),
    );
    // Positive, and never zero in front, as the encoding asks.
    const serial = randomBytes(16);
    serial[0] = 0x40 | ((serial[0] ?? 0) & 0x3f);
    const extensions = Der.value(
      Certificates.sequence,
      Der.extension("basicConstraints", true, Der.value(Certificates.sequence)),
      // Only "digital signature".
      Der.extension(
        "keyUsage",
        true,
        Der.value(Certificates.#bits, Buffer.from([7, 0x80])),
      ),
      Der.extension(
        "extendedKeyUsage",
        false,
        Der.value(Certificates.sequence, Der.oid("serverAuth")),
      ),
      // It tells this certificate apart from the one it replaces, which has the same name.
      Der.extension(
        "subjectKeyId",
        false,
        Der.value(Certificates.octets, randomBytes(20)),
      ),
      Der.extension(
        "altName",
        false,
        Der.value(
          Certificates.sequence,
          ...names.map((each) =>
            isIP(each) === 0
              ? Der.value(0x82, Buffer.from(each, "ascii"))
              : Der.value(0x87, Der.ipBytes(each)),
          ),
        ),
      ),
    );
    const body = Der.value(
      Certificates.sequence,
      Der.value(0xa0, Der.value(Certificates.#integer, Buffer.from([2]))),
      Der.value(Certificates.#integer, serial),
      algorithm,
      name,
      // An hour back, for a device whose clock is a little behind.
      Der.value(
        Certificates.sequence,
        Der.time(new Date(now.getTime() - 60 * 60 * 1000)),
        Der.time(
          new Date(
            now.getTime() + (Certificates.#validDays - 1) * Certificates.#dayMs,
          ),
        ),
      ),
      name,
      publicKey.export({ type: "spki", format: "der" }),
      Der.value(0xa3, extensions),
    );
    const signature = sign("sha256", body, privateKey);
    return {
      cert: Certificates.#pem(
        "CERTIFICATE",
        Der.value(
          Certificates.sequence,
          body,
          algorithm,
          Der.value(Certificates.#bits, Buffer.from([0]), signature),
        ),
      ),
      key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    };
  }

  /** Whether a certificate serves: for all these names, with this key, now and for some time yet. */
  static stillServes(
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
  static whyNot(pair: KeyPair, now: Date): string | null {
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

  /** Wrap DER as PEM. */
  static #pem(label: string, bytes: Buffer): string {
    const lines = bytes.toString("base64").match(/.{1,64}/g) ?? [];
    return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
  }
}
