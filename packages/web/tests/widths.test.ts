/** @file Tests that the styles ask for a width only in the sizes of decision 0043, and that the phone is one of them. */

import { describe, expect, it } from "vitest";

/** Every style sheet, and the script that has to agree with them. */
const sheets = import.meta.glob<string>("../src/ui/*.css", {
  query: "?raw",
  import: "default",
  eager: true,
});
const scripts = import.meta.glob<string>("../src/ui/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** Finds what the styles and scripts ask for. */
class Asked {
  /** The conditions with a width after a word, each once. */
  static widths(texts: Record<string, string>, word: RegExp): string[] {
    const all = Object.values(texts).flatMap((text) =>
      [...text.matchAll(word)].map(([, condition = ""]) => condition),
    );
    return [...new Set(all)].sort((a, b) => a.localeCompare(b));
  }
}

describe("widths", () => {
  it("asks for the window only for the shell", () => {
    expect(
      Asked.widths(sheets, /@media[^{]*?(\([^()]*width[^()]*\))/g),
    ).toStrictEqual([
      "(760px <= width < 1080px)",
      "(width < 760px)",
      "(width >= 760px)",
    ]);
  });

  it("asks for the room a page has in three sizes", () => {
    expect(
      Asked.widths(sheets, /@container[^{]*?(\([^()]*width[^()]*\))/g),
    ).toStrictEqual([
      "(width < 30rem)",
      "(width < 44rem)",
      "(width >= 44rem)",
      "(width >= 52rem)",
    ]);
  });

  it("knows a phone by the same width in scripts as in styles", () => {
    expect(Asked.widths(scripts, /"(\([^()"]*width[^()"]*\))"/g)).toStrictEqual(
      ["(width < 760px)"],
    );
  });
});
