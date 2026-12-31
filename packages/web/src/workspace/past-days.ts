/** @file Reads a day that has been, for saying when something was done. */

import { Dates, type PlainDate } from "@waymark/core";
import { ReadingContexts, type ActionContext } from "@waymark/sync";

import { FieldActions } from "./fields.ts";

/** Reads days up to today as they are typed. The same words mean a day to come when a task is planned. */
export class PastDays {
  static readonly #counted = /^(\d{1,4}|an?|one) (day|week|month|year)s? ago$/;
  /** The words that come round again, and after how many days or months. A second number is a year, which is meant. */
  static readonly #rounds: readonly (readonly [
    words: RegExp,
    unit: "days" | "months",
    length: number,
  ])[] = [
    [/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*$/, "days", 7],
    [/^(the )?\d{1,2}(st|nd|rd|th)$/, "months", 1],
    [
      /^(?!.*\d{4})(?!.*\d\D+\d).*\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|^\d{1,2}[./-]\d{1,2}$/,
      "months",
      12,
    ],
  ];
  /** Rounds to go back at most: February 29 can be eight years away, on either side of today. */
  static readonly #mostRounds = 16;

  readonly #context: ActionContext;
  readonly #today: PlainDate;

  constructor(context: ActionContext) {
    this.#context = context;
    this.#today = new ReadingContexts(context.state).localDate(context.now);
  }

  /**
   * The latest day up to today that a phrase such as "yesterday", "3 days ago", "last friday", or
   * "dec 28" names; null when it names none.
   */
  read(phrase: string): PlainDate | null {
    const text = phrase.trim().toLowerCase().replaceAll(/\s+/g, " ");
    const ago = PastDays.#counted.exec(text);
    if (ago !== null) {
      const [, count = "", unit = ""] = ago;
      const day = this.#ago(/^\d/.test(count) ? Number(count) : 1, unit);
      // Dates are not kept before that.
      return day.year < 100 ? null : day;
    }
    // "Last Friday" is never today.
    return text.startsWith("last ")
      ? this.#named(text.slice("last ".length), Dates.addDays(this.#today, -1))
      : this.#named(text, this.#today);
  }

  /** The day that words name, going back a round when they would mean one after `latest`. */
  #named(text: string, latest: PlainDate): PlainDate | null {
    const due = new FieldActions(this.#context).dueFromPhrase(text);
    if (due?.time !== null || due.recurrence !== null) {
      return null;
    }
    const date = Dates.parse(due.date);
    if (Dates.compare(date, latest) <= 0) {
      return date;
    }
    const round = PastDays.#rounds.find(([words]) => words.test(text));
    return round === undefined
      ? null
      : PastDays.#lastRound(date, latest, round[1], round[2]);
  }

  /** The latest day up to `latest` that is whole rounds before a date; a month without that day is passed over. */
  static #lastRound(
    date: PlainDate,
    latest: PlainDate,
    unit: "days" | "months",
    length: number,
  ): PlainDate | null {
    for (let times = 1; times <= PastDays.#mostRounds; times += 1) {
      const day =
        unit === "days"
          ? Dates.addDays(date, -length * times)
          : Dates.addMonths(date, -length * times);
      const isThatDay = unit === "days" || day.day === date.day;
      if (isThatDay && Dates.compare(day, latest) <= 0) {
        return day;
      }
    }
    return null;
  }

  /** The day some time before today. */
  #ago(count: number, unit: string): PlainDate {
    switch (unit) {
      case "day":
        return Dates.addDays(this.#today, -count);
      case "week":
        return Dates.addDays(this.#today, -7 * count);
      case "month":
        return Dates.addMonths(this.#today, -count);
      default:
        return Dates.addMonths(this.#today, -12 * count);
    }
  }
}
