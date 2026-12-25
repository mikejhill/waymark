/** @file Writing Markdown: what the keys do to a text beyond typing, as one change to make to it (P5). */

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

/** What a line of a list or quote begins with: its indent, its mark, and its box. */
const ITEM = /^(\s*)((?:>\s?)+|[-*+]\s+|(\d+)([.)])\s+)(\[[ xX]\]\s+)?/;

/** How far a list is moved in for a list inside it. */
const STEP = "  ";

/** Where the line that holds an offset begins. */
function lineStart(text: string, at: number): number {
  return text.lastIndexOf("\n", at - 1) + 1;
}

/** Where the line that holds an offset ends. */
function lineEnd(text: string, at: number): number {
  const end = text.indexOf("\n", at);
  return end === -1 ? text.length : end;
}

/** Whether the text around the caret is a line of a list. */
export function isInList({ text, start }: Selection): boolean {
  return ITEM.test(text.slice(lineStart(text, start), lineEnd(text, start)));
}

/** The box of the next item, which is not done yet. */
function emptied(box: string | undefined): string {
  return box === undefined ? "" : "[ ] ";
}

/** Go on with a list or quote on a new line, or end it from an item with nothing in it; null where Enter is only Enter. */
export function continueList(selection: Selection): TextChange | null {
  const { text, start, end } = selection;
  const top = lineStart(text, start);
  const line = text.slice(top, lineEnd(text, start));
  const item = ITEM.exec(line);
  if (item === null || start !== end || start < top + item[0].length) {
    return null;
  }
  const [begin, indent = "", mark = "", number, dot = ".", box] = item;
  if (line.slice(begin.length).trim() === "") {
    // One level out, and from the outermost to plain text.
    const outer = indent.slice(STEP.length);
    const words = indent === "" ? "" : `${outer}${begin.slice(indent.length)}`;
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
  const words = `\n${indent}${next}${emptied(box)}`;
  const caret = start + words.length;
  return { from: start, to: start, words, start: caret, end: caret };
}

/** Where the selected lines begin and end. */
function linesOf({ text, start, end }: Selection): {
  readonly from: number;
  readonly to: number;
} {
  // A selection that ends where a line begins does not mean that line.
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end;
  return { from: lineStart(text, start), to: lineEnd(text, last) };
}

/** Change each selected line, with the selection over all of them; a caret alone moves with its line. */
function eachLine(
  selection: Selection,
  change: (line: string, index: number) => string,
): TextChange {
  const { text, start, end } = selection;
  const { from, to } = linesOf(selection);
  const before = text.slice(from, to);
  const words = before.split("\n").map(change).join("\n");
  const caret = Math.max(from, end + words.length - before.length);
  return start === end
    ? { from, to, words, start: caret, end: caret }
    : { from, to, words, start: from, end: from + words.length };
}

/** Move the selected lines of a list one level in or out. */
export function indentList(selection: Selection, out: boolean): TextChange {
  return eachLine(selection, (line) =>
    out ? line.replace(/^(?: {1,2}|\t)/, "") : `${STEP}${line}`,
  );
}

/** The kinds of list a line can be made part of. */
export type ListKind = "bullets" | "numbers" | "checks";

/** Make the selected lines a list, or plain lines again when they are one already. */
export function toggleList(selection: Selection, kind: ListKind): TextChange {
  const isKind = (line: string): boolean => {
    const item = ITEM.exec(line);
    const has: ListKind =
      item?.[5] !== undefined
        ? "checks"
        : item?.[3] !== undefined
          ? "numbers"
          : "bullets";
    return item !== null && !item[2]?.startsWith(">") && has === kind;
  };
  const { from, to } = linesOf(selection);
  const all = selection.text.slice(from, to).split("\n").every(isKind);
  return eachLine(selection, (line, index) => {
    if (!all && isKind(line) && kind === "checks") {
      // Its box may be ticked already.
      return line;
    }
    const indent = /^\s*/.exec(line)?.[0] ?? "";
    const plain = line.replace(ITEM, "$1").slice(indent.length);
    const mark = {
      bullets: "- ",
      numbers: `${String(index + 1)}. `,
      checks: "- [ ] ",
    }[kind];
    return `${indent}${all ? "" : mark}${plain}`;
  });
}

/** Put a mark around what is selected, or take it away when it is there already. */
export function toggleMark(
  { text, start, end }: Selection,
  mark: string,
): TextChange {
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
export function linkTo(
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
export function addressIn(pasted: string): string | null {
  const text = pasted.trim();
  return /^https?:\/\/[^\s()<>]+$/i.test(text) ? text : null;
}

/** The boxes of checklists, in order, outside code. */
function boxesIn(text: string): number[] {
  const boxes: number[] = [];
  let fence: string | null = null;
  let at = 0;
  for (const line of text.split("\n")) {
    const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]?.slice(0, 3);
    if (mark !== undefined && (fence === null || fence === mark)) {
      fence = fence === null ? mark : null;
    } else if (fence === null) {
      const box = /^\s*(?:>\s?)*(?:(?:[-*+]|\d+[.)])\s+)+\[(?=[ xX]\]\s)/.exec(
        line,
      );
      if (box !== null) {
        boxes.push(at + box[0].length);
      }
    }
    at += line.length + 1;
  }
  return boxes;
}

/** How many boxes a text has that can be ticked. */
export function boxCount(text: string): number {
  return boxesIn(text).length;
}

/** The text with one of its boxes ticked, or cleared again. */
export function tickBox(text: string, index: number): string {
  const at = boxesIn(text)[index];
  return at === undefined
    ? text
    : `${text.slice(0, at)}${text[at] === " " ? "x" : " "}${text.slice(at + 1)}`;
}
