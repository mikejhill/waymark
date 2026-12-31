/** @file What is typed in a line that wraps: it has rows on the screen, but never a line break. */

import { Drafts } from "./drafts.ts";

/** Reads the field of a line. */
export class LineText {
  /** The text of a field without the line breaks that were pasted into it, and where the caret is then. */
  static of(field: HTMLTextAreaElement): {
    readonly value: string;
    readonly caret: number;
  } {
    const { value, selectionStart } = field;
    return value.includes("\n")
      ? {
          value: Drafts.oneLine(value),
          caret: Drafts.oneLine(value.slice(0, selectionStart)).length,
        }
      : { value, caret: selectionStart };
  }

  /** Whether a change to a field is only Enter, from a keyboard that sends no key for it. */
  static isEnter(event: Event): boolean {
    return (
      event instanceof InputEvent &&
      (event.inputType === "insertLineBreak" ||
        event.inputType === "insertParagraph")
    );
  }

  /** Whether an arrow key moves the caret within a field of several rows, rather than out of it. */
  static staysIn(field: HTMLTextAreaElement, key: string): boolean {
    const { value, selectionStart, scrollHeight } = field;
    const edge = key === "ArrowUp" ? 0 : value.length;
    return (
      (key === "ArrowUp" || key === "ArrowDown") &&
      selectionStart !== edge &&
      scrollHeight > 2 * Number.parseFloat(getComputedStyle(field).lineHeight)
    );
  }
}
