/** @file Save text the app made as a file on the user's device. */

/** Hands files to the browser. */
export class Downloads {
  /** Download text as a file. */
  static text(name: string, type: string, text: string): void {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = Downloads.#safeName(name);
    link.click();
    URL.revokeObjectURL(url);
  }

  /** A file name that every system accepts, from a name a person chose. */
  static #safeName(name: string): string {
    const safe = name.replace(/[^\p{L}\p{N} ._-]+/gu, " ").trim();
    return safe === "" ? "list" : safe;
  }
}
