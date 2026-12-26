/** @file Word splitting and the shared vocabulary of the task line grammar. */

import type { Weekday } from "../dates/index.ts";

/** One word of the input line with its character offsets. Commas are words of their own. */
export interface Word {
  readonly text: string;
  readonly lower: string;
  readonly start: number;
  readonly end: number;
}

/** A successful match of a grammar rule: its value and the index of the first word after it. */
export interface Match<T> {
  readonly value: T;
  readonly end: number;
}

/** Weekday names and abbreviations. */
export const WEEKDAY_NAMES: ReadonlyMap<string, Weekday> = new Map<
  string,
  Weekday
>([
  ["sun", 0],
  ["sunday", 0],
  ["mon", 1],
  ["monday", 1],
  ["tue", 2],
  ["tues", 2],
  ["tuesday", 2],
  ["wed", 3],
  ["weds", 3],
  ["wednesday", 3],
  ["thu", 4],
  ["thur", 4],
  ["thurs", 4],
  ["thursday", 4],
  ["fri", 5],
  ["friday", 5],
  ["sat", 6],
  ["saturday", 6],
]);

/** Month names and abbreviations, mapped to 1 through 12. */
export const MONTH_NAMES: ReadonlyMap<string, number> = new Map([
  ["jan", 1],
  ["january", 1],
  ["feb", 2],
  ["february", 2],
  ["mar", 3],
  ["march", 3],
  ["apr", 4],
  ["april", 4],
  ["may", 5],
  ["jun", 6],
  ["june", 6],
  ["jul", 7],
  ["july", 7],
  ["aug", 8],
  ["august", 8],
  ["sep", 9],
  ["sept", 9],
  ["september", 9],
  ["oct", 10],
  ["october", 10],
  ["nov", 11],
  ["november", 11],
  ["dec", 12],
  ["december", 12],
]);

/** Calendar units with their singular and plural spellings. */
export type Unit = "hour" | "day" | "week" | "month" | "year";

/** Unit words, including common abbreviations. */
export const UNIT_NAMES: ReadonlyMap<string, Unit> = new Map<string, Unit>([
  ["hour", "hour"],
  ["hours", "hour"],
  ["hr", "hour"],
  ["hrs", "hour"],
  ["day", "day"],
  ["days", "day"],
  ["week", "week"],
  ["weeks", "week"],
  ["wk", "week"],
  ["wks", "week"],
  ["month", "month"],
  ["months", "month"],
  ["year", "year"],
  ["years", "year"],
  ["yr", "year"],
  ["yrs", "year"],
]);

/** Splits a line into words and reads the ones that stand for numbers. */
export class Words {
  static readonly #ordinals: ReadonlyMap<string, number> = new Map([
    ["first", 1],
    ["second", 2],
    ["third", 3],
    ["fourth", 4],
    ["fifth", 5],
    ["last", -1],
  ]);

  /** Split a line into words and standalone commas, keeping offsets. */
  static split(line: string): Word[] {
    const words: Word[] = [];
    for (const match of line.matchAll(/[^\s,]+|,/g)) {
      words.push({
        text: match[0],
        lower: match[0].toLowerCase(),
        start: match.index,
        end: match.index + match[0].length,
      });
    }
    return words;
  }

  /** The lowercase text of the word at `index`, or an empty string past the end. */
  static at(words: readonly Word[], index: number): string {
    return words[index]?.lower ?? "";
  }

  /** Parse `1st`, `22nd`, `first`, or `last` (-1). */
  static ordinal(word: string): number | null {
    const named = Words.#ordinals.get(word);
    if (named !== undefined) {
      return named;
    }
    const match = /^(\d{1,2})(st|nd|rd|th)$/.exec(word);
    return match === null ? null : Number(match[1]);
  }

  /** Parse a positive whole number up to `most`, or `a` / `an` as one. */
  static count(word: string, most = 999): number | null {
    if (word === "a" || word === "an") {
      return 1;
    }
    const count = /^\d{1,6}$/.test(word) ? Number(word) : 0;
    return count > 0 && count <= most ? count : null;
  }
}
