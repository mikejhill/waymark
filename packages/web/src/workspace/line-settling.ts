/** @file Words of a line that later ones replace. */

import type { LineToken, TokenKind } from "@waymark/core";

import { LineParts, type LineText } from "./line-parts.ts";

/** Takes the words out of a line that later ones replace. */
export class LineSettling {
  /** Kinds of parts of which a line has one at most. */
  static readonly #single: ReadonlySet<TokenKind> = new Set([
    "due",
    "duration",
    "deadline",
    "priority",
    "project",
    "section",
    "assignee",
  ]);

  /**
   * The words that a pick or a page wrote, and that something typed since says otherwise: what
   * someone types counts. A word that ends at the caret may go on: "fri" can become "fries".
   */
  static overridden(
    line: LineText,
    read: (line: LineText) => readonly LineToken[],
    caret?: number,
  ): readonly LineToken[] {
    const written = new Set(line.written);
    if (written.size === 0) {
      return [];
    }
    const readWithout = (offsets: readonly number[]): readonly LineToken[] =>
      read({ ...line, disabled: [...line.disabled, ...offsets] });
    const typed = LineParts.wordOffsets({ start: 0, text: line.text }).filter(
      (offset) => !written.has(offset),
    );
    const own = readWithout(typed).filter((token) => written.has(token.start));
    // "at 5pm" typed beside a picked "tomorrow" is one time with it, until a day is typed too.
    const whole = read(line);
    const isShared = (token: LineToken): boolean =>
      whole.some(
        (each) =>
          each.kind === token.kind &&
          each.start <= token.start &&
          each.end >= token.end &&
          LineParts.wordOffsets(each).some((offset) => !written.has(offset)),
      ) && LineSettling.#timeFor(line, token, read) !== undefined;
    const gone = own.filter(
      (token) =>
        LineSettling.#single.has(token.kind) &&
        !isShared(token) &&
        readWithout(LineParts.wordOffsets(token)).some(
          ({ kind, start, end }) =>
            kind === token.kind && !written.has(start) && end !== caret,
        ),
    );
    // Another project has other sections and other people.
    return gone.some(({ kind }) => kind === "project")
      ? own.filter(
          (token) =>
            gone.includes(token) ||
            token.kind === "section" ||
            token.kind === "assignee",
        )
      : gone;
  }

  /**
   * A line in which what was typed counts: the words it says otherwise are gone, and a picked day
   * stands beside a time typed for it. The caret stays between the same words.
   */
  static settle(
    line: LineText,
    read: (line: LineText) => readonly LineToken[],
    caret?: number,
  ): { readonly line: Required<LineText>; readonly caret: number } {
    // The end is of use while there is no caret, and a day needs no waiting for its time.
    const all = LineSettling.overridden(line, read);
    const day = all.find(({ kind }) => kind === "due");
    const time =
      day === undefined ? undefined : LineSettling.#timeFor(line, day, read);
    const gone = LineSettling.overridden(line, read, caret).filter((token) =>
      time === undefined ? true : token.start !== day?.start,
    );
    const cut = time === undefined || day === undefined ? gone : [...gone, day];
    const at = caret ?? line.text.length;
    const before = (offset: number): number =>
      LineParts.cutOut(
        { text: line.text.slice(0, offset), disabled: [] },
        cut.filter(({ end }) => end <= offset),
      ).text.length;
    const settled = LineParts.cutOut(line, cut);
    if (time === undefined || day === undefined) {
      return { line: settled, caret: before(at) };
    }
    const to = before(time.end);
    return {
      line: LineParts.spliced(settled, to, to, ` ${day.text}`),
      caret: before(at) + (before(at) > to ? day.text.length + 1 : 0),
    };
  }

  /** A typed time that a picked day goes with, though they stand apart, or undefined. */
  static #timeFor(
    line: LineText,
    day: LineToken,
    read: (line: LineText) => readonly LineToken[],
  ): LineToken | undefined {
    const typed = read({
      ...line,
      disabled: [...line.disabled, ...LineParts.wordOffsets(day)],
    }).find(({ kind }) => kind === "due");
    if (typed === undefined) {
      return undefined;
    }
    const text = `${typed.text} ${day.text}`;
    const [both] = read({ text, disabled: [] });
    return both?.kind === "due" && both.text === text ? typed : undefined;
  }
}
