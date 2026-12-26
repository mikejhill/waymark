/** @file Writing Markdown: what the keys do to a text beyond typing, as one change to make to it (P5). */

import type { Selection, TextChange } from "./text-lines.ts";

/** Adds and takes away marks and links in Markdown. */
export class MarkdownMarks {
  /** Put a mark around what is selected, or take it away when it is there already. */
  static toggle({ text, start, end }: Selection, mark: string): TextChange {
    const length = mark.length;
    const isMarked =
      text.slice(start - length, start) === mark &&
      text.slice(end, end + length) === mark &&
      // One star is also the inner half of two.
      !(mark === "*" && text[start - 2] === "*" && text[start - 3] !== "*");
    const inner = text.slice(start, end);
    return isMarked
      ? {
          from: start - length,
          to: end + length,
          words: inner,
          start: start - length,
          end: end - length,
        }
      : {
          from: start,
          to: end,
          words: `${mark}${inner}${mark}`,
          start: start + length,
          end: end + length,
        };
  }

  /** Make a link of what is selected: to an address, or with the place for one selected. */
  static linkTo(
    { text, start, end }: Selection,
    address: string | null,
  ): TextChange {
    const inner = text.slice(start, end);
    const words = `[${inner}](${address ?? "https://"})`;
    if (inner === "") {
      return { from: start, to: end, words, start: start + 1, end: start + 1 };
    }
    const after = start + words.length;
    return address === null
      ? {
          from: start,
          to: end,
          words,
          start: start + inner.length + 3,
          end: after - 1,
        }
      : { from: start, to: end, words, start: after, end: after };
  }

  /** An address on its own, such as one pasted over words that are to lead to it; null for anything else. */
  static addressIn(pasted: string): string | null {
    const text = pasted.trim();
    return /^https?:\/\/[^\s()<>]+$/i.test(text) ? text : null;
  }
}
