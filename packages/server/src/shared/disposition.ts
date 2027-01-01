/** @file The header that says whether an answer is shown or saved, and under what name. */

/** Writes `Content-Disposition`. */
export class Disposition {
  /** The header's value for a file, whatever characters its name has. */
  static of(kind: "inline" | "attachment", name: string): string {
    // `encodeURIComponent` leaves these as they are, and the header does not allow them.
    const encoded = encodeURIComponent(name).replaceAll(
      /['()*]/g,
      (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    return `${kind}; filename*=UTF-8''${encoded}`;
  }
}
