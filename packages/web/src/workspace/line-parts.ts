/** @file Parts of a line, taken out and put in. */

import { LineEdits, type LineToken } from "@waymark/core";

/** A line and the offsets of its words kept as text. */
export interface LineText {
  readonly text: string;
  readonly disabled: readonly number[];
  /** Where the words begin that picking a field wrote, rather than someone typing. */
  readonly written?: readonly number[];
}

/** Takes parts out of a line, and puts others in. */
export class LineParts {
  /** Take parts out of a line, with the space after each. */
  static without(line: LineText, tokens: readonly LineToken[]): LineText {
    return [...tokens]
      .sort((a, b) => b.start - a.start)
      .reduce(({ text, disabled, written = [] }, { start, end }): LineText => {
        const before = text.slice(0, start);
        const after = text.slice(end).trimStart();
        const next = after === "" ? before.trimEnd() : `${before}${after}`;
        const moved = (offsets: readonly number[]): readonly number[] =>
          LineEdits.moveOffsets(
            text,
            next,
            Math.min(start, next.length),
            offsets,
          );
        return {
          text: next,
          disabled: moved(disabled),
          written: moved(written),
        };
      }, line);
  }

  /** The offsets of the words in a part of a line. */
  static wordOffsets({
    start,
    text,
  }: Pick<LineToken, "start" | "text">): number[] {
    return [...text.matchAll(/[^\s,]+/g)].map((word) => start + word.index);
  }

  /** Take parts out of a line. Its words that meant nothing beside them still do not, whatever they are next to now. */
  static withoutParts(
    line: LineText,
    tokens: readonly LineToken[],
    isGone: (token: LineToken) => boolean,
    read: (line: LineText) => readonly LineToken[],
  ): LineText {
    const said = new Set(tokens.flatMap((item) => LineParts.wordOffsets(item)));
    const plain = LineParts.wordOffsets({ start: 0, text: line.text }).filter(
      (offset) => !said.has(offset),
    );
    const gone = tokens.filter(isGone);
    const stillPlain = new Set(
      LineParts.without({ ...line, disabled: plain }, gone).disabled,
    );
    let next = LineParts.without(line, gone);
    const wronglyRead = (): number[] =>
      read(next)
        .flatMap((item) => LineParts.wordOffsets(item))
        .filter(
          (offset) => stillPlain.has(offset) && !next.disabled.includes(offset),
        );
    // A second priority counts once the first is gone, and so may a third.
    for (let more = wronglyRead(); more.length > 0; more = wronglyRead()) {
      next = { ...next, disabled: [...next.disabled, ...more] };
    }
    return next;
  }

  /** Put words in place of a stretch of a line; the offsets after it move along. */
  static spliced(
    { text, disabled, written = [] }: LineText,
    start: number,
    end: number,
    words: string,
  ): Required<LineText> {
    const shift = words.length - (end - start);
    const moved = (offsets: readonly number[]): readonly number[] =>
      offsets
        .filter((offset) => offset < start || offset >= end)
        .map((offset) => (offset >= end ? offset + shift : offset));
    return {
      text: `${text.slice(0, start)}${words}${text.slice(end)}`,
      disabled: moved(disabled),
      written: [
        ...moved(written),
        ...LineParts.wordOffsets({ start, text: words }),
      ],
    };
  }

  /** Take a stretch out of a line with the space after it. */
  static gapless(line: LineText, start: number, end: number): LineText {
    const space = /^\s*/.exec(line.text.slice(end))?.[0].length ?? 0;
    return LineParts.spliced(line, start, end + space, "");
  }

  /** A line without some of its parts, each with the space after it, and with what is around them as it was. */
  static cutOut(
    line: LineText,
    tokens: readonly LineToken[],
  ): Required<LineText> {
    return [...tokens]
      .sort((a, b) => b.start - a.start)
      .reduce(
        (next, { start, end }) => ({
          written: [],
          ...LineParts.gapless(next, start, end),
        }),
        { written: [], ...line },
      );
  }
}
