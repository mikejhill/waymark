/** @file The few marks of Markdown that a title can have: they shape words, and never the line (P5). */

/** What a mark does to the words in it. */
export type InlineMark = "bold" | "italic" | "underline" | "strike" | "code";

/** Plain words and where they are in the text, or a mark around more. */
export type InlinePart =
  | { readonly text: string; readonly at: number }
  | { readonly mark: InlineMark; readonly parts: readonly InlinePart[] };

/** Where a mark begins and ends. */
interface Found {
  readonly mark: InlineMark;
  readonly sign: string;
  /** Where its closing sign is. */
  readonly end: number;
}

/** Reads the marks in one line of text. */
export class InlineText {
  /** The signs, those that hold others first. Markdown itself has none for underlining. */
  static readonly #signs: readonly (readonly [string, InlineMark])[] = [
    ["**", "bold"],
    ["__", "bold"],
    ["~~", "strike"],
    ["++", "underline"],
    ["*", "italic"],
    ["_", "italic"],
  ];
  static readonly #anySign = /[*_~+`]/;
  /** Twice as long as a title can be: what is longer is still being cut, and is not read. */
  static readonly #longest = 1000;
  static readonly #word = /[\p{L}\p{N}]/u;

  /** The parts of a text. A sign that opens nothing, or is inside a word, is a character like others. */
  static parse(text: string): readonly InlinePart[] {
    return text.length <= InlineText.#longest && InlineText.#anySign.test(text)
      ? InlineText.#partsOf(text, 0, new Set())
      : [{ text, at: 0 }];
  }

  /** The words alone, for where nothing can be shaped, such as a notification. */
  static plain(text: string): string {
    return InlineText.#anySign.test(text)
      ? InlineText.#wordsOf(InlineText.parse(text))
      : text;
  }

  /** The words of parts, without their marks. */
  static #wordsOf(parts: readonly InlinePart[]): string {
    return parts
      .map((part) =>
        "text" in part ? part.text : InlineText.#wordsOf(part.parts),
      )
      .join("");
  }

  /**
   * The parts of a stretch of text.
   * @param text - The stretch.
   * @param from - Where it is in the whole text.
   * @param within - The marks around it, which do not open again.
   */
  static #partsOf(
    text: string,
    from: number,
    within: ReadonlySet<InlineMark>,
  ): InlinePart[] {
    const parts: InlinePart[] = [];
    let start = 0;
    const flush = (end: number): void => {
      if (end > start) {
        parts.push({ text: text.slice(start, end), at: from + start });
      }
    };
    let index = 0;
    while (index < text.length) {
      const found = InlineText.#markAt(text, index, within);
      if (found === null) {
        index += 1;
        continue;
      }
      const { mark, sign, end } = found;
      const first = index + sign.length;
      const inner = text.slice(first, end);
      flush(index);
      parts.push({
        mark,
        parts:
          mark === "code"
            ? [{ text: inner, at: from + first }]
            : InlineText.#partsOf(
                inner,
                from + first,
                new Set([...within, mark]),
              ),
      });
      index = end + sign.length;
      start = index;
    }
    flush(text.length);
    return parts;
  }

  /** The mark that begins at a place, or null. */
  static #markAt(
    text: string,
    index: number,
    within: ReadonlySet<InlineMark>,
  ): Found | null {
    if (text.charAt(index) === "`") {
      const end = InlineText.#codeEnd(text, index);
      return end === null ? null : { mark: "code", sign: "`", end };
    }
    const sign = InlineText.#signs.find(([each]) =>
      text.startsWith(each, index),
    );
    if (
      sign === undefined ||
      within.has(sign[1]) ||
      !InlineText.#opens(text, index, sign[0])
    ) {
      return null;
    }
    const end = InlineText.#endOf(text, index + sign[0].length, sign[0]);
    return end === null ? null : { mark: sign[1], sign: sign[0], end };
  }

  /** Whether a sign can open: not inside a word, and right before one. */
  static #opens(text: string, index: number, sign: string): boolean {
    const before = text.charAt(index - 1);
    const after = text.charAt(index + sign.length);
    return (
      !InlineText.#word.test(before) &&
      before !== sign.charAt(0) &&
      /\S/.test(after)
    );
  }

  /** Where code that begins at a place ends, or null when none begins there. */
  static #codeEnd(text: string, index: number): number | null {
    const end = text.charAt(index) === "`" ? text.indexOf("`", index + 1) : -1;
    return end > index + 1 ? end : null;
  }

  /** Where the sign that closes is, or null. One inside code is a part of that. */
  static #endOf(text: string, first: number, sign: string): number | null {
    let index = first;
    while (index < text.length) {
      const code = InlineText.#codeEnd(text, index);
      if (code !== null) {
        index = code + 1;
      } else if (text.startsWith(sign, index)) {
        // Of three stars the last two close what two opened, and the first what one did inside.
        const run = InlineText.#runFrom(text, index);
        const at = index + run - sign.length;
        if (at > first && InlineText.#closes(text, index, run, sign)) {
          return at;
        }
        index += run;
      } else {
        index += 1;
      }
    }
    return null;
  }

  /** Whether a run of characters closes a sign: right after a word, and not inside one. */
  static #closes(
    text: string,
    index: number,
    run: number,
    sign: string,
  ): boolean {
    return (
      InlineText.#fits(run, sign) &&
      /\S/.test(text.charAt(index - 1)) &&
      !InlineText.#word.test(text.charAt(index + run))
    );
  }

  /** How many of the same character follow each other from a place. */
  static #runFrom(text: string, index: number): number {
    let end = index;
    while (text.charAt(end) === text.charAt(index)) {
      end += 1;
    }
    return end - index;
  }

  /** Whether a run of characters can close a sign: as many, or three for both of its kinds at once. */
  static #fits(run: number, sign: string): boolean {
    return run === sign.length || (run === 3 && /^[*_]/.test(sign));
  }
}
