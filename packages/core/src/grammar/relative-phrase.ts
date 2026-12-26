/** @file Reads days counted from today, such as `tomorrow`, `next week`, and `in 3 days`. */

import {
  Dates,
  type DatePattern,
  type PlainDate,
  type Weekday,
} from "../dates/index.ts";
import { CalendarDates } from "./calendar-dates.ts";
import {
  MONTH_NAMES,
  UNIT_NAMES,
  WEEKDAY_NAMES,
  Words,
  type Match,
  type Word,
} from "./words.ts";

/** Settings that change how dates are read. */
export interface DateContext {
  readonly today: PlainDate;
  /** Minutes since midnight now; used for hourly rules. */
  readonly nowMinutes: number;
  /** How to read numeric dates such as `03/04`. */
  readonly dateOrder: "mdy" | "dmy";
  /** The format a person spelled out for their dates: what it writes can be typed, too. */
  readonly datePattern?: DatePattern | undefined;
  /** The weekday "next week" lands on. */
  readonly weekStart: Weekday;
}

/** Reads the days in a line's words that count from today. */
export class RelativePhrases {
  /** Days from today, by word. */
  static readonly #dayOffsets: ReadonlyMap<string, number> = new Map([
    ["today", 0],
    ["tod", 0],
    ["tonight", 0],
    ["tomorrow", 1],
    ["tom", 1],
    ["tmr", 1],
    ["yesterday", -1],
  ]);

  readonly #words: readonly Word[];
  readonly #context: DateContext;

  constructor(words: readonly Word[], context: DateContext) {
    this.#words = words;
    this.#context = context;
  }

  /** `today`, `tod`, `tomorrow`, `tom`, `tmr`, `yesterday`. */
  relativeDay(index: number): Match<PlainDate> | null {
    const { today } = this.#context;

    const offset = RelativePhrases.#dayOffsets.get(
      Words.at(this.#words, index),
    );
    return offset === undefined
      ? null
      : { value: Dates.addDays(today, offset), end: index + 1 };
  }

  /** A weekday name: the next such day, today included. */
  weekdayName(index: number): Match<PlainDate> | null {
    const { today } = this.#context;

    const day = WEEKDAY_NAMES.get(Words.at(this.#words, index));
    return day === undefined
      ? null
      : { value: Dates.nextWeekdayOnOrAfter(today, day), end: index + 1 };
  }

  /** `next week`, `next month`, `next year`, `next weekend`, `next friday`. */
  nextPeriod(index: number): Match<PlainDate> | null {
    if (Words.at(this.#words, index) !== "next") {
      return null;
    }
    const { today, weekStart } = this.#context;
    const word = Words.at(this.#words, index + 1);
    const thisWeek = Dates.startOfWeek(today, weekStart);
    const day = WEEKDAY_NAMES.get(word);
    const candidates = new Map([
      ["week", Dates.addDays(thisWeek, 7)],
      ["weekend", Dates.addDays(Dates.nextWeekdayOnOrAfter(today, 6), 7)],
      ["month", Dates.of(today.year, today.month + 1, 1)],
      ["year", Dates.of(today.year + 1, 1, 1)],
    ]);
    const value =
      day === undefined
        ? candidates.get(word)
        : Dates.nextWeekdayOnOrAfter(Dates.addDays(thisWeek, 7), day);
    return value === undefined ? null : { value, end: index + 2 };
  }

  /** `this weekend`, `this friday`. */
  thisPeriod(index: number): Match<PlainDate> | null {
    const { today } = this.#context;

    if (Words.at(this.#words, index) !== "this") {
      return null;
    }
    const word = Words.at(this.#words, index + 1);
    const day = word === "weekend" ? 6 : WEEKDAY_NAMES.get(word);
    return day === undefined
      ? null
      : { value: Dates.nextWeekdayOnOrAfter(today, day), end: index + 2 };
  }

  /** `in 3 days`, `in a week`, `in 2 months`. */
  inPeriod(index: number): Match<PlainDate> | null {
    const { today } = this.#context;

    if (Words.at(this.#words, index) !== "in") {
      return null;
    }
    const unit = Words.at(this.#words, index + 2);
    const most =
      UNIT_NAMES.get(unit) === "day" ? CalendarDates.mostDays : undefined;
    const count = Words.count(Words.at(this.#words, index + 1), most);
    const value =
      count === null ? null : CalendarDates.addUnits(today, count, unit);
    return value === null ? null : { value, end: index + 3 };
  }

  /** `3 days from now`. */
  fromNow(index: number): Match<PlainDate> | null {
    const { today } = this.#context;

    const count = Words.count(Words.at(this.#words, index));
    const fromWords =
      Words.at(this.#words, index + 2) === "from" &&
      Words.at(this.#words, index + 3) === "now";
    if (count === null || !fromWords) {
      return null;
    }
    const value = CalendarDates.addUnits(
      today,
      count,
      Words.at(this.#words, index + 1),
    );
    return value === null ? null : { value, end: index + 4 };
  }

  /** `end of month`, `eom`. */
  endOfMonthPhrase(index: number): Match<PlainDate> | null {
    const { today } = this.#context;

    if (Words.at(this.#words, index) === "eom") {
      return { value: Dates.endOfMonth(today), end: index + 1 };
    }
    const phrase = [0, 1, 2].map((offset) =>
      Words.at(this.#words, index + offset),
    );
    return phrase.join(" ") === "end of month"
      ? { value: Dates.endOfMonth(today), end: index + 3 }
      : null;
  }

  /** `mid january`: the 15th. */
  midMonth(index: number): Match<PlainDate> | null {
    const { today } = this.#context;

    const month = MONTH_NAMES.get(Words.at(this.#words, index + 1));
    if (Words.at(this.#words, index) !== "mid" || month === undefined) {
      return null;
    }
    const value = CalendarDates.upcoming(month, 15, null, today);
    return value === null ? null : { value, end: index + 2 };
  }
}
