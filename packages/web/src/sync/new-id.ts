/** @file Ids for new things, also where the page is served over plain HTTP. */

/** What the browser always offers for randomness; `randomUUID` is there only over HTTPS or on localhost. */
type RandomSource = Pick<Crypto, "getRandomValues"> &
  Partial<Pick<Crypto, "randomUUID">>;

/** Makes ids. */
export class Ids {
  /** A new random id (UUID version 4). */
  static next(source: RandomSource = crypto): string {
    if (source.randomUUID !== undefined) {
      return source.randomUUID();
    }
    const bytes = source.getRandomValues(new Uint8Array(16));
    const hex = Array.from(bytes, (byte, index) =>
      // The version and the variant have their fixed places (RFC 9562).
      (index === 6
        ? (byte & 0x0f) | 0x40
        : index === 8
          ? (byte & 0x3f) | 0x80
          : byte
      )
        .toString(16)
        .padStart(2, "0"),
    ).join("");
    return [
      hex.slice(0, 8),
      hex.slice(8, 12),
      hex.slice(12, 16),
      hex.slice(16, 20),
      hex.slice(20),
    ].join("-");
  }
}
