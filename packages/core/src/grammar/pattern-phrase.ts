/** @file Reads what comes after `every`, such as `2 weeks on mon, thu`. */

import { type Weekday } from "../dates/index.ts";
import { type Frequency, type NthWeekday } from "../recurrence/index.ts";
import {
  MONTH_NAMES,
  UNIT_NAMES,
  WEEKDAY_NAMES,
  Words,
  type Match,
  type Word,
} from "./words.ts";

/** The pattern part of a rule, before bounds and anchor are known. */
export interface Pattern {
  readonly frequency: Frequency;
  readonly interval: number;
  readonly weekdays: readonly Weekday[];
  readonly monthDays: readonly number[];
  readonly nthWeekday: NthWeekday | null;
  readonly month: number | null;
  readonly time: number | null;
}

/** A rule that reads a recurrence pattern at `index`. */
export type PatternRule = (index: number) => Match<Pattern> | null;

/** Reads how often something repeats in a line's words. */
export class PatternPhrases {
  static readonly empty: Pattern = {
    frequency: "day",
    interval: 1,
    weekdays: [],
    monthDays: [],
    nthWeekday: null,
    month: null,
    time: null,
  };
  static readonly #workdays: readonly Weekday[] = [1, 2, 3, 4, 5];
  static readonly #weekend: readonly Weekday[] = [6, 0];
  static readonly #dayParts: ReadonlyMap<string, number> = new Map([
    ["morning", 9 * 60],
    ["afternoon", 15 * 60],
    ["evening", 19 * 60],
    ["night", 22 * 60],
  ]);

  readonly #patternRules: readonly PatternRule[] = [
    (index) => this.#yearlyDate(index),
    (index) => this.#nthWeekday(index),
    (index) => this.#monthDayList(index),
    (index) => this.#intervalPeriod(index),
    (index) => this.#weekdayList(index),
    (index) => this.#namedPeriod(index),
  ];
  readonly #words: readonly Word[];

  constructor(words: readonly Word[]) {
    this.#words = words;
  }

  /** Read the pattern after `every`, or a shorthand such as `daily`. */
  parsePattern(index: number): Match<Pattern> | null {
    for (const rule of this.#patternRules) {
      const match = rule(index);
      if (match !== null) {
        return match;
      }
    }
    return null;
  }

  /** `day`, `weekday`, `workday`, `weekend`, `week`, `month`, `year`, `morning`. */
  #namedPeriod(index: number): Match<Pattern> | null {
    const word = Words.at(this.#words, index);
    const end = index + 1;
    if (word === "weekday" || word === "workday") {
      return {
        value: {
          ...PatternPhrases.empty,
          frequency: "week",
          weekdays: PatternPhrases.#workdays,
        },
        end,
      };
    }
    if (word === "weekend") {
      return {
        value: {
          ...PatternPhrases.empty,
          frequency: "week",
          weekdays: PatternPhrases.#weekend,
        },
        end,
      };
    }
    const time = PatternPhrases.#dayParts.get(word);
    if (time !== undefined) {
      return { value: { ...PatternPhrases.empty, time }, end };
    }
    const unit = UNIT_NAMES.get(word);
    return unit === undefined || word.endsWith("s")
      ? null
      : { value: { ...PatternPhrases.empty, frequency: unit }, end };
  }

  /** Read a list joined by commas or "and", using `item` for each entry. */
  #list<T>(
    index: number,
    item: (word: string) => T | undefined | null,
  ): Match<T[]> {
    const items: T[] = [];
    let end = index;
    let cursor = index;
    for (;;) {
      const value = item(Words.at(this.#words, cursor));
      if (value === undefined || value === null) {
        return { value: items, end };
      }
      if (!items.includes(value)) {
        items.push(value);
      }
      end = cursor + 1;
      const separator = Words.at(this.#words, end);
      cursor = separator === "," || separator === "and" ? end + 1 : end;
    }
  }

  /** `mon, wed and fri`. */
  #weekdayList(index: number): Match<Pattern> | null {
    const days = this.#list(index, (word) => WEEKDAY_NAMES.get(word));
    return days.value.length === 0
      ? null
      : {
          value: {
            ...PatternPhrases.empty,
            frequency: "week",
            weekdays: days.value,
          },
          end: days.end,
        };
  }

  /** `2nd tuesday`, `last friday`. */
  #nthWeekday(index: number): Match<Pattern> | null {
    const n = Words.ordinal(Words.at(this.#words, index));
    const day = WEEKDAY_NAMES.get(Words.at(this.#words, index + 1));
    if (n === null || day === undefined || n > 5) {
      return null;
    }
    return {
      value: {
        ...PatternPhrases.empty,
        frequency: "month",
        nthWeekday: { n, weekday: day },
      },
      end: index + 2,
    };
  }

  /** One day of the month at `index`: `15th`, or `last day` as -1. */
  #monthDayAt(index: number): Match<number> | null {
    if (
      Words.at(this.#words, index) === "last" &&
      Words.at(this.#words, index + 1) === "day"
    ) {
      return { value: -1, end: index + 2 };
    }
    const value = Words.ordinal(Words.at(this.#words, index));
    return value !== null && value > 0 && value <= 31
      ? { value, end: index + 1 }
      : null;
  }

  /** `1st, 15th`, `last day`, `1st and last day`. */
  #monthDayList(index: number): Match<Pattern> | null {
    const days: number[] = [];
    let end = index;
    let day = this.#monthDayAt(index);
    while (day !== null) {
      if (!days.includes(day.value)) {
        days.push(day.value);
      }
      end = day.end;
      const separator = Words.at(this.#words, end);
      day = this.#monthDayAt(
        separator === "," || separator === "and" ? end + 1 : end,
      );
    }
    return days.length === 0
      ? null
      : {
          value: {
            ...PatternPhrases.empty,
            frequency: "month",
            monthDays: days,
          },
          end,
        };
  }

  /** Read a day of the month as `27` or `27th`. */
  static #dayOfMonth(word: string): number | null {
    const value = /^\d{1,2}$/.test(word) ? Number(word) : Words.ordinal(word);
    return value !== null && value >= 1 && value <= 31 ? value : null;
  }

  /** `jan 27`, `27th january`. */
  #yearlyDate(index: number): Match<Pattern> | null {
    const monthFirst = MONTH_NAMES.get(Words.at(this.#words, index));
    const dayFirst = MONTH_NAMES.get(Words.at(this.#words, index + 1));
    const month = monthFirst ?? dayFirst;
    const dayWord = Words.at(
      this.#words,
      monthFirst === undefined ? index : index + 1,
    );
    const day = PatternPhrases.#dayOfMonth(dayWord);
    if (month === undefined || day === null) {
      return null;
    }
    return {
      value: {
        ...PatternPhrases.empty,
        frequency: "year",
        month,
        monthDays: [day],
      },
      end: index + 2,
    };
  }

  /** The days an interval names after `on`: `mon, fri`, `the 31st`, `the 2nd tue`, `feb 29`. */
  #onDays(index: number, frequency: Frequency): Match<Pattern> | null {
    if (Words.at(this.#words, index) !== "on") {
      return null;
    }
    const start =
      Words.at(this.#words, index + 1) === "the" ? index + 2 : index + 1;
    switch (frequency) {
      case "week":
        return this.#weekdayList(start);
      case "month":
        return this.#nthWeekday(start) ?? this.#monthDayList(start);
      case "year":
        return this.#yearlyDate(start);
      case "hour":
      case "day":
        return null;
    }
  }

  /** `3 days`, `other week`, `2 hours`, `2 months on the 31st`. */
  #intervalPeriod(index: number): Match<Pattern> | null {
    const first = Words.at(this.#words, index);
    const interval = first === "other" ? 2 : Words.count(first);
    const unit = UNIT_NAMES.get(Words.at(this.#words, index + 1));
    if (interval === null || unit === undefined || first === "a") {
      return null;
    }
    const days = this.#onDays(index + 2, unit);
    if (days?.value.frequency !== unit) {
      return {
        value: { ...PatternPhrases.empty, frequency: unit, interval },
        end: index + 2,
      };
    }
    return { value: { ...days.value, interval }, end: days.end };
  }
}
