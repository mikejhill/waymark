/** @file Reads times of day, such as `5pm`, `17:00`, and `2pm-4pm`. */

import { Words, type Match, type Word } from "./words.ts";

/** A time of day, with a duration when it was written as a range such as `2pm-4pm`. */
export interface TimeValue {
  readonly minutes: number;
  readonly durationMinutes: number | null;
}

/** Reads the times in a line's words. */
export class TimePhrases {
  static readonly #twelveHourClock = /^(\d{1,2})(?::([0-5]\d))?(am|pm|a|p)$/;
  static readonly #twentyFourHour = /^([01]?\d|2[0-3]):([0-5]\d)$/;

  readonly #words: readonly Word[];

  constructor(words: readonly Word[]) {
    this.#words = words;
  }

  /** A time, with an optional leading "at": `at 5pm`, `5 pm`, `17:00`, `at 9`, `2pm-4pm`. */
  timeAt(index: number): Match<TimeValue> | null {
    const hasAt = Words.at(this.#words, index) === "at";
    const at = hasAt ? index + 1 : index;
    const word = Words.at(this.#words, at);
    const range = TimePhrases.#timeRange(word);
    if (range !== null) {
      return { value: range, end: at + 1 };
    }
    const clock = TimePhrases.#clockWord(word);
    if (clock !== null) {
      return { value: { minutes: clock, durationMinutes: null }, end: at + 1 };
    }
    const next = Words.at(this.#words, at + 1);
    if (/^\d{1,2}$/.test(word) && /^(am|pm)$/.test(next)) {
      const minutes = TimePhrases.#twelveHour(Number(word), 0, next);
      return minutes === null
        ? null
        : { value: { minutes, durationMinutes: null }, end: at + 2 };
    }
    if (hasAt && /^\d{1,2}$/.test(word) && Number(word) <= 23) {
      return {
        value: { minutes: Number(word) * 60, durationMinutes: null },
        end: at + 1,
      };
    }
    return null;
  }

  /** Convert a 12-hour clock reading to minutes since midnight. */
  static #twelveHour(
    hour: number,
    minute: number,
    meridiem: string,
  ): number | null {
    if (hour < 1 || hour > 12) {
      return null;
    }
    const base = hour % 12;
    return (meridiem.startsWith("p") ? base + 12 : base) * 60 + minute;
  }

  /** Read one clock word: `5pm`, `5:30pm`, `17:00`, `noon`, `midnight`. */
  static #clockWord(word: string): number | null {
    if (word === "noon" || word === "midday") {
      return 720;
    }
    if (word === "midnight") {
      return 0;
    }
    const twelve = TimePhrases.#twelveHourClock.exec(word);
    if (twelve !== null) {
      return TimePhrases.#twelveHour(
        Number(twelve[1]),
        Number(twelve[2] ?? 0),
        twelve[3] ?? "",
      );
    }
    const twentyFour = TimePhrases.#twentyFourHour.exec(word);
    return twentyFour === null
      ? null
      : Number(twentyFour[1]) * 60 + Number(twentyFour[2]);
  }

  /** Read `2pm-4pm` as a start time and a duration. */
  static #timeRange(word: string): TimeValue | null {
    const parts = word.split("-");
    if (parts.length !== 2) {
      return null;
    }
    const start = TimePhrases.#clockWord(parts[0] ?? "");
    const end = TimePhrases.#clockWord(parts[1] ?? "");
    if (start === null || end === null || end <= start) {
      return null;
    }
    return { minutes: start, durationMinutes: end - start };
  }
}
