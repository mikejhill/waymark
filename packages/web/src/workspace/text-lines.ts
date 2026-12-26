/** @file The lines of a selection. */

/** A text with what is selected in it. */
export interface Selection {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/** Put `words` in place of a stretch of the text, and select from `start` to `end` after it. */
export interface TextChange {
  readonly from: number;
  readonly to: number;
  readonly words: string;
  readonly start: number;
  readonly end: number;
}

/** Finds the lines of a selection. */
export class TextLines {
  /** Where the line that holds an offset begins. */
  static startOf(text: string, at: number): number {
    return text.lastIndexOf("\n", at - 1) + 1;
  }

  /** Where the line that holds an offset ends. */
  static endOf(text: string, at: number): number {
    const end = text.indexOf("\n", at);
    return end === -1 ? text.length : end;
  }

  /** Where the selected lines begin and end. */
  static of({ text, start, end }: Selection): {
    readonly from: number;
    readonly to: number;
  } {
    // A selection that ends where a line begins does not mean that line.
    const last = end > start && text[end - 1] === "\n" ? end - 1 : end;
    return {
      from: TextLines.startOf(text, start),
      to: TextLines.endOf(text, last),
    };
  }

  /** Change each selected line, with the selection over all of them; a caret alone moves with its line. */
  static change(
    selection: Selection,
    change: (line: string, index: number) => string,
  ): TextChange {
    const { text, start, end } = selection;
    const { from, to } = TextLines.of(selection);
    const before = text.slice(from, to);
    const words = before.split("\n").map(change).join("\n");
    const caret = Math.max(from, end + words.length - before.length);
    return start === end
      ? { from, to, words, start: caret, end: caret }
      : { from, to, words, start: from, end: from + words.length };
  }
}
