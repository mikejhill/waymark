/** @file Tests the marks a title can have. */

import { describe, expect, it } from "vitest";

import { InlineText, type InlinePart } from "../../src/index.ts";

/** Writes parts in a way that is easy to compare. */
class Shown {
  /** The parts with a letter for each mark: `b(bold)`. */
  static of(text: string): string {
    return Shown.#all(InlineText.parse(text));
  }

  /** Some parts, one after another. */
  static #all(parts: readonly InlinePart[]): string {
    return parts
      .map((part) =>
        "text" in part
          ? part.text
          : `${part.mark.charAt(0)}(${Shown.#all(part.parts)})`,
      )
      .join("");
  }
}

describe("marks in a title", () => {
  it.each([
    ["Call **Sam** now", "Call b(Sam) now"],
    ["a __bold__ word", "a b(bold) word"],
    ["*soon* or _later_", "i(soon) or i(later)"],
    ["~~old~~ new", "s(old) new"],
    ["++must++ do", "u(must) do"],
    ["Run `npm *i*`", "Run c(npm *i*)"],
    ["**very *very* much**", "b(very i(very) much)"],
    ["***both***", "b(i(both))"],
    ["**Run `a** b` now**", "b(Run c(a** b) now)"],
    ["(**x**), **y**!", "(b(x)), b(y)!"],
    ["**ein schöner** Tag", "b(ein schöner) Tag"],
  ])("shape words: %s", (text, shown) => {
    expect(Shown.of(text)).toBe(shown);
  });

  it.each([
    "2 * 3 * 4",
    "2*3*4",
    "snake_case_name",
    "C++ and D++",
    "a ** b",
    "**open",
    "``",
    "* ",
    "*.ts",
    "____",
    "****",
    "~5 or ~6",
    "x**y**z",
    "",
  ])("leave other text alone: %s", (text) => {
    expect(Shown.of(text)).toBe(text);
    expect(InlineText.plain(text)).toBe(text);
  });

  it("are gone from the plain words", () => {
    expect(InlineText.plain("**Pay** _the_ `rent`")).toBe("Pay the rent");
  });

  it("say where words are, for the caret", () => {
    expect(InlineText.parse("a **b *c***")).toStrictEqual([
      { text: "a ", at: 0 },
      {
        mark: "bold",
        parts: [
          { text: "b ", at: 4 },
          { mark: "italic", parts: [{ text: "c", at: 7 }] },
        ],
      },
    ]);
  });

  it("do not take long to read, however many there are", () => {
    const start = performance.now();
    for (const sign of ["*", "**", "_a", "*a ", "`", "~~a", "++a "]) {
      InlineText.parse(sign.repeat(330));
      InlineText.parse(sign.repeat(100_000));
    }
    expect(performance.now() - start).toBeLessThan(200);
  });
});
