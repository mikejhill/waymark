/** @file Grammar rules for date and time phrases: "tomorrow", "next friday", "jan 27 at 5pm", "in 3 days". */

import { Dates, type PlainDate } from "../dates/index.ts";
import { CalendarDates } from "./calendar-dates.ts";
import { RelativePhrases, type DateContext } from "./relative-phrase.ts";
import { TimePhrases, type TimeValue } from "./time-phrase.ts";
import { MONTH_NAMES, Words, type Match, type Word } from "./words.ts";

/** A date with an optional time. */
export interface DateTimeValue {
  readonly date: PlainDate;
  readonly time: TimeValue | null;
}

/** A grammar rule: match at `index` or return null. */
type Rule = (index: number) => Match<PlainDate> | null;

/** Reads the dates and times in a line's words. */
export class DatePhrases {
  static readonly #isoText = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/;
  static readonly #numericText =
    /^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2}|\d{4}))?$/;
  /** With hyphens only when the year is whole: `3-4` counts something, and `10-12-14` may. */
  static readonly #hyphenDate = /^(\d{1,2})-(\d{1,2})-(\d{4})$/;
  /** More words than any written date has. */
  static readonly #longestDate = 20;

  readonly #words: readonly Word[];
  readonly #context: DateContext;

  readonly #dateRules: readonly Rule[] = [
    (index) => this.#ownFormat(index),
    (index) => this.#relative.relativeDay(index),
    (index) => this.#relative.nextPeriod(index),
    (index) => this.#relative.thisPeriod(index),
    (index) => this.#relative.inPeriod(index),
    (index) => this.#relative.fromNow(index),
    (index) => this.#relative.endOfMonthPhrase(index),
    (index) => this.#relative.midMonth(index),
    (index) => this.#monthDay(index),
    (index) => this.#dayMonth(index),
    (index) => this.#isoDate(index),
    (index) => this.#numericDate(index),
    (index) => this.#theOrdinal(index),
    (index) => this.#relative.weekdayName(index),
  ];
  readonly #times: TimePhrases;
  readonly #relative: RelativePhrases;

  constructor(words: readonly Word[], context: DateContext) {
    this.#words = words;
    this.#context = context;
    this.#times = new TimePhrases(words);
    this.#relative = new RelativePhrases(words, context);
  }

  /** A date phrase, with an optional leading "on". */
  dateAt(index: number): Match<PlainDate> | null {
    const start = Words.at(this.#words, index) === "on" ? index + 1 : index;
    for (const rule of this.#dateRules) {
      const match = rule(start);
      if (match !== null) {
        return match;
      }
    }
    return null;
  }

  /** A month name on its own, as the first of that month: used after "starting". */
  monthStartAt(index: number): Match<PlainDate> | null {
    const { today } = this.#context;

    const month = MONTH_NAMES.get(Words.at(this.#words, index));
    // A day that the month does not have, as in "feb 30", is no reason to take its first.
    const hasDay = /^\d{1,2}(st|nd|rd|th)?$/.test(
      Words.at(this.#words, index + 1),
    );
    if (month === undefined || hasDay) {
      return null;
    }
    const value = CalendarDates.upcoming(month, 1, null, today);
    return value === null ? null : { value, end: index + 1 };
  }

  /** A date, a time, or both in either order: `tomorrow at 5pm`, `5pm friday`, `at noon`. */
  dateTimeAt(index: number): Match<DateTimeValue> | null {
    const dated = this.#dateThenTime(index);
    if (dated !== null) {
      return dated;
    }
    const time = this.#times.timeAt(index);
    if (time === null) {
      return null;
    }
    const after = this.dateAt(time.end);
    return {
      value: { date: after?.value ?? this.#context.today, time: time.value },
      end: after?.end ?? time.end,
    };
  }

  /** Read a day of the month written as `27` or `27th`. */
  static #dayNumber(word: string): number | null {
    if (/^\d{1,2}$/.test(word)) {
      return Number(word);
    }
    const ordinal = Words.ordinal(word);
    return ordinal !== null && ordinal > 0 ? ordinal : null;
  }

  /** Read an optional four-digit year at `index`, also after a comma. */
  #optionalYear(index: number): Match<number | null> {
    const at = Words.at(this.#words, index) === "," ? index + 1 : index;
    const word = Words.at(this.#words, at);
    return /^\d{4}$/.test(word)
      ? { value: Number(word), end: at + 1 }
      : { value: null, end: index };
  }

  /** A date just as the person's own format writes it. */
  #ownFormat(index: number): Match<PlainDate> | null {
    const { today, datePattern } = this.#context;

    if (datePattern === undefined) {
      return null;
    }
    let text = "";
    let before: Word | undefined;
    const ends = new Map<number, number>();
    for (const [offset, word] of this.#words
      .slice(index, index + DatePhrases.#longestDate)
      .entries()) {
      const apart = before !== undefined && word.start > before.end;
      text += `${apart ? " " : ""}${word.lower}`;
      ends.set(text.length, index + offset + 1);
      before = word;
    }
    const written = datePattern.read(text);
    const end = written === null ? undefined : ends.get(written.length);
    if (written === null || end === undefined) {
      return null;
    }
    const value = CalendarDates.upcoming(
      written.month,
      written.day,
      written.year,
      today,
    );
    return value === null ? null : { value, end };
  }

  /** `jan 27`, `january 27th 2027`. */
  #monthDay(index: number): Match<PlainDate> | null {
    const { today } = this.#context;

    const month = MONTH_NAMES.get(Words.at(this.#words, index));
    const day = DatePhrases.#dayNumber(Words.at(this.#words, index + 1));
    if (month === undefined || day === null) {
      return null;
    }
    const year = this.#optionalYear(index + 2);
    const value = CalendarDates.upcoming(month, day, year.value, today);
    return value === null ? null : { value, end: year.end };
  }

  /** `27 jan`, `27th january 2027`. */
  #dayMonth(index: number): Match<PlainDate> | null {
    const { today } = this.#context;

    const day = DatePhrases.#dayNumber(Words.at(this.#words, index));
    const month = MONTH_NAMES.get(Words.at(this.#words, index + 1));
    if (month === undefined || day === null) {
      return null;
    }
    const year = this.#optionalYear(index + 2);
    const value = CalendarDates.upcoming(month, day, year.value, today);
    return value === null ? null : { value, end: year.end };
  }

  /** `2027-01-27`, also with slashes or dots. */
  #isoDate(index: number): Match<PlainDate> | null {
    const match = DatePhrases.#isoText.exec(Words.at(this.#words, index));
    if (match === null) {
      return null;
    }
    const value = CalendarDates.realDate(
      Number(match[1]),
      Number(match[3]),
      Number(match[4]),
    );
    return value === null ? null : { value, end: index + 1 };
  }

  /** `27/01`, `01/27/2027`, read by the date order setting. */
  #numericDate(index: number): Match<PlainDate> | null {
    const { today, dateOrder } = this.#context;

    const word = Words.at(this.#words, index);
    const match =
      DatePhrases.#numericText.exec(word) ?? DatePhrases.#hyphenDate.exec(word);
    if (match === null) {
      return null;
    }
    const first = Number(match[1]);
    const second = Number(match[2]);
    const [month, day] =
      dateOrder === "mdy" ? [first, second] : [second, first];
    const rawYear = match[3];
    const year =
      rawYear === undefined
        ? null
        : Number(rawYear.length === 2 ? `20${rawYear}` : rawYear);
    const value = CalendarDates.upcoming(month, day, year, today);
    return value === null ? null : { value, end: index + 1 };
  }

  /** True for "the first snow" and "the second draft", where the ordinal counts things, not days. */
  static #countsThings(ordinal: string, next: string): boolean {
    return /^[a-z]+$/.test(ordinal) && /^[a-z]+$/.test(next) && next !== "at";
  }

  /** `the 27th`: the next date with that day of the month. */
  #theOrdinal(index: number): Match<PlainDate> | null {
    const { today } = this.#context;

    const day = DatePhrases.#dayNumber(Words.at(this.#words, index + 1));
    if (
      Words.at(this.#words, index) !== "the" ||
      day === null ||
      DatePhrases.#countsThings(
        Words.at(this.#words, index + 1),
        Words.at(this.#words, index + 2),
      )
    ) {
      return null;
    }
    for (let months = 0; months < 12; months++) {
      const month = Dates.addMonths({ ...today, day: 1 }, months);
      const value = CalendarDates.realDate(month.year, month.month, day);
      if (value !== null && Dates.compare(value, today) >= 0) {
        return { value, end: index + 2 };
      }
    }
    return null;
  }

  /** A date followed by an optional time: `tomorrow at 5pm`. */
  #dateThenTime(index: number): Match<DateTimeValue> | null {
    const date = this.dateAt(index);
    if (date === null) {
      return null;
    }
    const time = this.#times.timeAt(date.end);
    return {
      value: { date: date.value, time: time?.value ?? null },
      end: time?.end ?? date.end,
    };
  }
}
