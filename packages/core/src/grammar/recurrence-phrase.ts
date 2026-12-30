/** @file Grammar rules for recurrence phrases: "every mon, fri at 9am", "every! 3 days", "every 2nd tuesday until jun". */

import { Dates, type PlainDate } from "../dates/index.ts";
import {
  Recurrence,
  type Frequency,
  type RecurrenceRule,
} from "../recurrence/index.ts";
import { DatePhrases } from "./date-phrase.ts";
import { PatternPhrases, type Pattern } from "./pattern-phrase.ts";
import { type DateContext } from "./relative-phrase.ts";
import { TimePhrases, type TimeValue } from "./time-phrase.ts";
import { Words, type Match, type Word } from "./words.ts";

/** A parsed recurrence: the rule, the first due date, and its time. */
export interface RecurrenceValue {
  readonly rule: RecurrenceRule;
  readonly first: PlainDate;
  readonly time: TimeValue | null;
}

/** Optional trailing parts: a time, `starting <date>`, `until <date>`, and `due <date>`. */
interface Bounds {
  readonly time: TimeValue | null;
  readonly starting: PlainDate | null;
  readonly until: PlainDate | null;
  /** The date it is on now, when that was moved off the pattern. */
  readonly due: PlainDate | null;
}

/** Reads the repeating dates in a line's words. */
export class RecurrencePhrases {
  static readonly #shorthand: ReadonlyMap<string, Frequency> = new Map<
    string,
    Frequency
  >([
    ["daily", "day"],
    ["weekly", "week"],
    ["monthly", "month"],
    ["yearly", "year"],
    ["annually", "year"],
  ]);

  /** What each word before a date says about the repeat. */
  static readonly #bounds: ReadonlyMap<string, "starting" | "until" | "due"> =
    new Map([
      ["starting", "starting"],
      ["from", "starting"],
      ["until", "until"],
      ["ending", "until"],
      ["due", "due"],
    ]);

  readonly #words: readonly Word[];
  readonly #context: DateContext;
  readonly #dates: DatePhrases;
  readonly #times: TimePhrases;
  readonly #patterns: PatternPhrases;

  constructor(words: readonly Word[], context: DateContext) {
    this.#words = words;
    this.#context = context;
    this.#dates = new DatePhrases(words, context);
    this.#times = new TimePhrases(words);
    this.#patterns = new PatternPhrases(words);
  }

  /** A recurrence phrase: `every`, `every!`, or a shorthand, then a pattern and optional bounds. */
  recurrenceAt(index: number): Match<RecurrenceValue> | null {
    const lead = this.#parseLead(index);
    if (lead === null) {
      return null;
    }
    const pattern =
      lead.shorthand === null
        ? this.#patterns.parsePattern(lead.patternIndex)
        : {
            value: { ...PatternPhrases.empty, frequency: lead.shorthand },
            end: lead.patternIndex,
          };
    if (pattern === null) {
      return null;
    }
    const bounds = this.#parseBounds(pattern.end);
    const start =
      bounds.value.starting ?? bounds.value.due ?? this.#context.today;
    const time = RecurrencePhrases.#chooseTime(pattern.value, bounds.value);
    const rule: RecurrenceRule = {
      basis: lead.basis,
      frequency: pattern.value.frequency,
      interval: pattern.value.interval,
      weekdays: pattern.value.weekdays,
      monthDays: pattern.value.monthDays,
      nthWeekday: pattern.value.nthWeekday,
      month: pattern.value.month,
      anchor: Dates.format(start),
      until:
        bounds.value.until === null ? null : Dates.format(bounds.value.until),
    };
    const first = bounds.value.due ?? new Recurrence(rule).next(start, true);
    if (first === null) {
      return null;
    }
    const value = this.#withHourlyStart(rule, first, time);
    return value === null ? null : { value, end: bounds.end };
  }

  /** Read one bound keyword and its date: `starting jan`, `from mar 3`, `until jun 1`, `ending friday`, `due may 4`. */
  #parseBound(index: number): Match<Partial<Bounds>> | null {
    const bound = RecurrencePhrases.#bounds.get(Words.at(this.#words, index));
    if (bound === undefined) {
      return null;
    }
    const date =
      this.#dates.dateAt(index + 1) ?? this.#dates.monthStartAt(index + 1);
    if (date === null) {
      return null;
    }
    return {
      value: { [bound]: date.value },
      end: date.end,
    };
  }

  /** Read any mix of time and bounds after the pattern. */
  #parseBounds(index: number): Match<Bounds> {
    let bounds: Bounds = { time: null, starting: null, until: null, due: null };
    let cursor = index;
    for (;;) {
      const time = bounds.time === null ? this.#times.timeAt(cursor) : null;
      if (time !== null) {
        bounds = { ...bounds, time: time.value };
        cursor = time.end;
        continue;
      }
      const bound = this.#parseBound(cursor);
      if (bound === null) {
        return { value: bounds, end: cursor };
      }
      bounds = { ...bounds, ...bound.value };
      cursor = bound.end;
    }
  }

  /** Read the `every` keyword or a shorthand, returning the basis and the index of the pattern. */
  #parseLead(index: number): {
    basis: RecurrenceRule["basis"];
    patternIndex: number;
    shorthand: Frequency | null;
  } | null {
    const word = Words.at(this.#words, index);
    const shorthand = RecurrencePhrases.#shorthand.get(word);
    if (shorthand !== undefined) {
      return { basis: "schedule", patternIndex: index + 1, shorthand };
    }
    if (word === "every" || word === "ev") {
      return { basis: "schedule", patternIndex: index + 1, shorthand: null };
    }
    if (word === "every!" || word === "ev!") {
      return { basis: "completion", patternIndex: index + 1, shorthand: null };
    }
    return null;
  }

  /** Choose the time of day: an explicit time wins over a day part such as "morning". */
  static #chooseTime(pattern: Pattern, bounds: Bounds): TimeValue | null {
    if (bounds.time !== null) {
      return bounds.time;
    }
    return pattern.time === null
      ? null
      : { minutes: pattern.time, durationMinutes: null };
  }

  /** An hourly rule with no time starts at the next whole hour, which may be tomorrow, past its end. */
  #withHourlyStart(
    rule: RecurrenceRule,
    first: PlainDate,
    time: TimeValue | null,
  ): RecurrenceValue | null {
    if (rule.frequency !== "hour" || time !== null) {
      return { rule, first, time };
    }
    const hour = Math.ceil(this.#context.nowMinutes / 60) * 60;
    const tomorrow =
      hour >= 1440 && Dates.compare(first, this.#context.today) === 0;
    const start = tomorrow ? Dates.addDays(first, 1) : first;
    if (rule.until !== null && Dates.format(start) > rule.until) {
      return null;
    }
    return {
      rule,
      first: start,
      time: { minutes: hour % 1440, durationMinutes: null },
    };
  }
}
