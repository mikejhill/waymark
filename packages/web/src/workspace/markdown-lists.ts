/** @file Lists in Markdown. */

import { TextLines, type Selection, type TextChange } from "./text-lines.ts";

/** The kinds of list a line can be made part of. */
export type ListKind = "bullets" | "numbers" | "checks";

/** Edits lists in Markdown. */
export class MarkdownLists {
  /** What a line of a list or quote begins with: its indent, its mark, and its box. */
  static readonly #item =
    /^(\s*)((?:>\s?)+|[-*+]\s+|(\d+)([.)])\s+)(\[[ xX]\]\s+)?/;
  /** How far a list is moved in for a list inside it. */
  static readonly #step = "  ";

  /** Whether the text around the caret is a line of a list. */
  static holds({ text, start }: Selection): boolean {
    return MarkdownLists.#item.test(
      text.slice(TextLines.startOf(text, start), TextLines.endOf(text, start)),
    );
  }

  /** Go on with a list or quote on a new line, or end it from an item with nothing in it; null where Enter is only Enter. */
  static next(selection: Selection): TextChange | null {
    const { text, start, end } = selection;
    const top = TextLines.startOf(text, start);
    const line = text.slice(top, TextLines.endOf(text, start));
    const item = MarkdownLists.#item.exec(line);
    if (item === null || start !== end || start < top + item[0].length) {
      return null;
    }
    const [begin, indent = "", mark = "", number, dot = ".", box] = item;
    if (line.slice(begin.length).trim() === "") {
      // One level out, and from the outermost to plain text.
      const outer = indent.slice(MarkdownLists.#step.length);
      const words =
        indent === "" ? "" : `${outer}${begin.slice(indent.length)}`;
      const caret = top + words.length;
      return {
        from: top,
        to: top + line.length,
        words,
        start: caret,
        end: caret,
      };
    }
    const next =
      number === undefined ? mark : `${String(Number(number) + 1)}${dot} `;
    const words = `\n${indent}${next}${MarkdownLists.#emptied(box)}`;
    const caret = start + words.length;
    return { from: start, to: start, words, start: caret, end: caret };
  }

  /** Move the selected lines of a list one level in or out. */
  static indent(selection: Selection, out: boolean): TextChange {
    return TextLines.change(selection, (line) =>
      out
        ? line.replace(/^(?: {1,2}|\t)/, "")
        : `${MarkdownLists.#step}${line}`,
    );
  }

  /** Make the selected lines a list, or plain lines again when they are one already. */
  static toggle(selection: Selection, kind: ListKind): TextChange {
    const isKind = (line: string): boolean => {
      const item = MarkdownLists.#item.exec(line);
      const has: ListKind =
        item?.[5] !== undefined
          ? "checks"
          : item?.[3] !== undefined
            ? "numbers"
            : "bullets";
      return item !== null && item[2]?.startsWith(">") !== true && has === kind;
    };
    const { from, to } = TextLines.of(selection);
    const all = selection.text.slice(from, to).split("\n").every(isKind);
    return TextLines.change(selection, (line, index) => {
      if (!all && isKind(line) && kind === "checks") {
        // Its box may be ticked already.
        return line;
      }
      const indent = /^\s*/.exec(line)?.[0] ?? "";
      const plain = line
        .replace(MarkdownLists.#item, "$1")
        .slice(indent.length);
      const mark = {
        bullets: "- ",
        numbers: `${String(index + 1)}. `,
        checks: "- [ ] ",
      }[kind];
      return `${indent}${all ? "" : mark}${plain}`;
    });
  }

  /** How many boxes a text has that can be ticked. */
  static boxCount(text: string): number {
    return MarkdownLists.#boxesIn(text).length;
  }

  /** The text with one of its boxes ticked, or cleared again. */
  static tickBox(text: string, index: number): string {
    const at = MarkdownLists.#boxesIn(text)[index];
    return at === undefined
      ? text
      : `${text.slice(0, at)}${text[at] === " " ? "x" : " "}${text.slice(at + 1)}`;
  }

  /** The box of the next item, which is not done yet. */
  static #emptied(box: string | undefined): string {
    return box === undefined ? "" : "[ ] ";
  }

  /** The boxes of checklists, in order, outside code. */
  static #boxesIn(text: string): number[] {
    const boxes: number[] = [];
    let fence: string | null = null;
    let at = 0;
    for (const line of text.split("\n")) {
      const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]?.slice(0, 3);
      if (mark !== undefined && (fence === null || fence === mark)) {
        fence = fence === null ? mark : null;
      } else if (fence === null) {
        const box =
          /^\s*(?:>\s?)*(?:(?:[-*+]|\d+[.)])\s+)+\[(?=[ xX]\]\s)/.exec(line);
        if (box !== null) {
          boxes.push(at + box[0].length);
        }
      }
      at += line.length + 1;
    }
    return boxes;
  }
}
