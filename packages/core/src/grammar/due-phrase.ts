/** @file Reads due phrases: a repeating date, or a date, a time, or both. */

import { Dates, TimeOfDay } from "../dates/index.ts";
import type { Due } from "../model/index.ts";
import { DatePhrases } from "./date-phrase.ts";
import { RecurrencePhrases } from "./recurrence-phrase.ts";
import type { DateContext } from "./relative-phrase.ts";
import { type TimeValue } from "./time-phrase.ts";
import { type Match, type Word } from "./words.ts";

/** A due date found in the line, before it is turned into a `Due`. */
export interface DueMatch {
  readonly due: Due;
  readonly time: TimeValue | null;
}

/** Reads the due phrases in a line's words. */
export class DuePhrases {
  readonly #recurrences: RecurrencePhrases;
  readonly #dates: DatePhrases;

  constructor(words: readonly Word[], context: DateContext) {
    this.#recurrences = new RecurrencePhrases(words, context);
    this.#dates = new DatePhrases(words, context);
  }

  /** Try a recurrence, then a plain date or time, at one word index. */
  at(index: number): Match<DueMatch> | null {
    const recurrence = this.#recurrences.recurrenceAt(index);
    if (recurrence !== null) {
      const { rule, first, time } = recurrence.value;
      return {
        value: {
          due: {
            date: Dates.format(first),
            time: time === null ? null : TimeOfDay.format(time.minutes),
            recurrence: rule,
            text: "",
          },
          time,
        },
        end: recurrence.end,
      };
    }
    const dateTime = this.#dates.dateTimeAt(index);
    if (dateTime === null) {
      return null;
    }
    const { date, time } = dateTime.value;
    return {
      value: {
        due: {
          date: Dates.format(date),
          time: time === null ? null : TimeOfDay.format(time.minutes),
          recurrence: null,
          text: "",
        },
        time,
      },
      end: dateTime.end,
    };
  }
}
