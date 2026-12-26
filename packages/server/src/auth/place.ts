/** @file Where a request comes from: the network address, and the browser and system in words. */

import { isIP } from "node:net";

/** Who is on the other end, as far as the request says. */
export interface Place {
  readonly address: string;
  /** Such as "Firefox on Windows"; empty when it does not say. */
  readonly device: string;
}

/** Names devices by what their browsers say. */
export class Devices {
  /** Browsers by what they call themselves; the first that fits, as most also claim to be others. */
  static readonly #browsers: readonly (readonly [RegExp, string])[] = [
    [/\bEdg(?:e|A|iOS)?\//, "Edge"],
    [/\bOPR\//, "Opera"],
    [/\bSamsungBrowser\//, "Samsung Internet"],
    [/\b(?:Firefox|FxiOS)\//, "Firefox"],
    [/\b(?:Chrome|CriOS)\//, "Chrome"],
    [/\bSafari\//, "Safari"],
  ];
  /** Systems by what they are called; the first that fits. */
  static readonly #systems: readonly (readonly [RegExp, string])[] = [
    [/\biPhone\b/, "iPhone"],
    [/\biPad\b/, "iPad"],
    [/\bAndroid\b/, "Android"],
    [/\bWindows\b/, "Windows"],
    [/\bCrOS\b/, "ChromeOS"],
    [/\bMac OS X\b/, "Mac"],
    [/\bLinux\b/, "Linux"],
  ];

  /** The browser and system in a `User-Agent` header, in words; empty when neither is known. */
  static nameOf(userAgent: string | undefined): string {
    const find = (
      names: readonly (readonly [RegExp, string])[],
    ): string | null =>
      names.find(([pattern]) => pattern.test(userAgent ?? ""))?.[1] ?? null;
    return [find(Devices.#browsers), find(Devices.#systems)]
      .filter((name) => name !== null)
      .join(" on ");
  }
}

/** Reads network addresses. */
export class Networks {
  /** An address in its shortest usual form: IPv4 without its IPv6 wrapping, and without a zone. */
  static plain(address: string): string {
    const [bare = ""] = address.trim().split("%");
    const wrapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(bare)?.[1];
    return (wrapped ?? bare).slice(0, 60);
  }

  /**
   * What to count guesses by. One IPv6 customer has at least 2^64 addresses, so those count together.
   */
  static networkOf(address: string): string {
    if (isIP(address) !== 6) {
      return address;
    }
    const [head = "", tail] = address.toLowerCase().split("::");
    const groups = (part: string): string[] =>
      part === "" ? [] : part.split(":");
    const before = groups(head);
    const after = groups(tail ?? "");
    const missing = Math.max(0, 8 - before.length - after.length);
    return [...before, ...Array.from({ length: missing }, () => "0"), ...after]
      .slice(0, 4)
      .map((group) => group.replace(/^0+(?=.)/, ""))
      .join(":");
  }
}
