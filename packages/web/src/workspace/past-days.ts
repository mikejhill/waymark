/** @file Reads a day that has been, for saying when something was done. */

import { Dates, type PlainDate } from "@waymark/core";
import { ReadingContexts, type ActionContext } from "@waymark/sync";

import { FieldActions } from "./fields.ts";

/** Reads days up to today as they are typed. The same words mean a day to come when a task is planned. */
export class PastDays {
  static readonly #counted = /^(\d{1,4}|an?|one) (day|week|month|year)s? ago$/;
  /** How far back the same words come round again, by what was typed. A year that is typed is meant. */
  static readonly #rounds: readonly (readonly [
    RegExp,
    (date: PlainDate) => PlainDate,
  ])[] = [
    [
      /^(mon|tue|wed|thu|fri|sat|sun)[a-z]*$/,
      (date) => Dates.addDays(date, -7),
    ],
    [/^(the )?\d{1,2}(st|nd|rd|th)$/, (date) => Dates.addMonths(date, -1)],
    [
      /^(?!.*\d{4})(.*\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|\d{1,2}[./-]\d{1,2}$)/,
      (date) => Dates.addMonths(date, -12),
    ],
  ];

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
      return this.#ago(/^\d/.test(count) ? Number(count) : 1, unit);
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
    const back = PastDays.#rounds.find(([pattern]) => pattern.test(text))?.[1];
    return (
      [date, ...(back === undefined ? [] : [back(date)])].find(
        (day) => Dates.compare(day, latest) <= 0,
      ) ?? null
    );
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
