/** @file Reads durations, such as `30m`, `1.5 hours`, and `1h30m`. */

import { Words, type Match, type Word } from "./words.ts";

/** Reads durations. */
export class DurationPhrases {
  static readonly #durationPart =
    /^(\d+(?:\.\d+)?)(h|hr|hrs|hours?|m|min|mins|minutes?)$/;

  /** Read `30m`, `1h`, `1.5 hours`, or `1h30m` as minutes. */
  static durationAt(
    words: readonly Word[],
    index: number,
  ): Match<number> | null {
    const word = Words.at(words, index);
    const joined = /^(\d+)h(\d+)m$/.exec(word);
    if (joined !== null) {
      return {
        value: Number(joined[1]) * 60 + Number(joined[2]),
        end: index + 1,
      };
    }
    const single = DurationPhrases.#durationPart.exec(word);
    if (single !== null) {
      return DurationPhrases.#toMinutes(single, index + 1);
    }
    if (!/^\d+(\.\d+)?$/.test(word)) {
      return null;
    }
    return DurationPhrases.#toMinutes(
      DurationPhrases.#durationPart.exec(
        `${word}${Words.at(words, index + 1)}`,
      ),
      index + 2,
    );
  }

  /** Convert a duration regex match to minutes. */
  static #toMinutes(
    match: RegExpExecArray | null,
    end: number,
  ): Match<number> | null {
    if (match === null) {
      return null;
    }
    const amount = Number(match[1]);
    const minutes = (match[2] ?? "").startsWith("h") ? amount * 60 : amount;
    return minutes > 0 ? { value: Math.round(minutes), end } : null;
  }
}
