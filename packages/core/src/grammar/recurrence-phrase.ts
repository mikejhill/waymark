/** @file Grammar rules for recurrence phrases: "every mon, fri at 9am", "every! 3 days", "every 2nd tuesday until jun". */

import { formatIsoDate, type PlainDate, type Weekday } from "../dates/index.js";
import {
  nextOccurrence,
  type Frequency,
  type NthWeekday,
  type RecurrenceRule,
} from "../recurrence/index.js";

import {
  parseDate,
  parseMonthStart,
  parseTime,
  type DateContext,
  type TimeValue,
} from "./date-phrase.js";
import {
  MONTH_NAMES,
  UNIT_NAMES,
  WEEKDAY_NAMES,
  parseCount,
  parseOrdinal,
  wordAt,
  type Match,
  type Word,
} from "./words.js";

/** The pattern part of a rule, before bounds and anchor are known. */
interface Pattern {
  readonly frequency: Frequency;
  readonly interval: number;
  readonly weekdays: readonly Weekday[];
  readonly monthDays: readonly number[];
  readonly nthWeekday: NthWeekday | null;
  readonly month: number | null;
  readonly time: number | null;
}

/** A parsed recurrence: the rule, the first due date, and its time. */
export interface RecurrenceValue {
  readonly rule: RecurrenceRule;
  readonly first: PlainDate;
  readonly time: TimeValue | null;
}

/** A rule that reads a recurrence pattern at `index`. */
type PatternRule = (
  words: readonly Word[],
  index: number,
) => Match<Pattern> | null;

const EMPTY: Pattern = {
  frequency: "day",
  interval: 1,
  weekdays: [],
  monthDays: [],
  nthWeekday: null,
  month: null,
  time: null,
};

const SHORTHAND: ReadonlyMap<string, Frequency> = new Map<string, Frequency>([
  ["daily", "day"],
  ["weekly", "week"],
  ["monthly", "month"],
  ["yearly", "year"],
  ["annually", "year"],
]);

const DAY_PARTS: ReadonlyMap<string, number> = new Map([
  ["morning", 9 * 60],
  ["afternoon", 15 * 60],
  ["evening", 19 * 60],
  ["night", 22 * 60],
]);

const WORKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5];
const WEEKEND: readonly Weekday[] = [6, 0];

/** `day`, `weekday`, `workday`, `weekend`, `week`, `month`, `year`, `morning`. */
const namedPeriod: PatternRule = (words, index) => {
  const word = wordAt(words, index);
  const end = index + 1;
  if (word === "weekday" || word === "workday") {
    return { value: { ...EMPTY, frequency: "week", weekdays: WORKDAYS }, end };
  }
  if (word === "weekend") {
    return { value: { ...EMPTY, frequency: "week", weekdays: WEEKEND }, end };
  }
  const time = DAY_PARTS.get(word);
  if (time !== undefined) {
    return { value: { ...EMPTY, time }, end };
  }
  const unit = UNIT_NAMES.get(word);
  return unit === undefined || word.endsWith("s")
    ? null
    : { value: { ...EMPTY, frequency: unit }, end };
};

/** `3 days`, `other week`, `2 hours`. */
const intervalPeriod: PatternRule = (words, index) => {
  const first = wordAt(words, index);
  const interval = first === "other" ? 2 : parseCount(first);
  const unit = UNIT_NAMES.get(wordAt(words, index + 1));
  if (interval === null || unit === undefined || first === "a") {
    return null;
  }
  return { value: { ...EMPTY, frequency: unit, interval }, end: index + 2 };
};

/** Read a list joined by commas or "and", using `item` for each entry. */
function list<T>(
  words: readonly Word[],
  index: number,
  item: (word: string) => T | undefined | null,
): Match<T[]> {
  const items: T[] = [];
  let end = index;
  let cursor = index;
  for (;;) {
    const value = item(wordAt(words, cursor));
    if (value === undefined || value === null) {
      return { value: items, end };
    }
    items.push(value);
    end = cursor + 1;
    const separator = wordAt(words, end);
    cursor = separator === "," || separator === "and" ? end + 1 : end;
  }
}

/** `mon, wed and fri`. */
const weekdayList: PatternRule = (words, index) => {
  const days = list(words, index, (word) => WEEKDAY_NAMES.get(word));
  return days.value.length === 0
    ? null
    : {
        value: { ...EMPTY, frequency: "week", weekdays: days.value },
        end: days.end,
      };
};

/** `2nd tuesday`, `last friday`. */
const nthWeekday: PatternRule = (words, index) => {
  const n = parseOrdinal(wordAt(words, index));
  const day = WEEKDAY_NAMES.get(wordAt(words, index + 1));
  if (n === null || day === undefined || n > 5) {
    return null;
  }
  return {
    value: { ...EMPTY, frequency: "month", nthWeekday: { n, weekday: day } },
    end: index + 2,
  };
};

/** `1st, 15th`, `last day`. */
const monthDayList: PatternRule = (words, index) => {
  if (wordAt(words, index) === "last" && wordAt(words, index + 1) === "day") {
    return {
      value: { ...EMPTY, frequency: "month", monthDays: [-1] },
      end: index + 2,
    };
  }
  const days = list(words, index, (word) => {
    const value = parseOrdinal(word);
    return value !== null && value > 0 && value <= 31 ? value : null;
  });
  return days.value.length === 0
    ? null
    : {
        value: { ...EMPTY, frequency: "month", monthDays: days.value },
        end: days.end,
      };
};

/** Read a day of the month as `27` or `27th`. */
function dayOfMonth(word: string): number | null {
  const value = /^\d{1,2}$/.test(word) ? Number(word) : parseOrdinal(word);
  return value !== null && value >= 1 && value <= 31 ? value : null;
}

/** `jan 27`, `27th january`. */
const yearlyDate: PatternRule = (words, index) => {
  const monthFirst = MONTH_NAMES.get(wordAt(words, index));
  const dayFirst = MONTH_NAMES.get(wordAt(words, index + 1));
  const month = monthFirst ?? dayFirst;
  const dayWord = wordAt(words, monthFirst === undefined ? index : index + 1);
  const day = dayOfMonth(dayWord);
  if (month === undefined || day === null) {
    return null;
  }
  return {
    value: { ...EMPTY, frequency: "year", month, monthDays: [day] },
    end: index + 2,
  };
};

const PATTERN_RULES: readonly PatternRule[] = [
  yearlyDate,
  nthWeekday,
  monthDayList,
  intervalPeriod,
  weekdayList,
  namedPeriod,
];

/** Read the pattern after `every`, or a shorthand such as `daily`. */
function parsePattern(
  words: readonly Word[],
  index: number,
): Match<Pattern> | null {
  for (const rule of PATTERN_RULES) {
    const match = rule(words, index);
    if (match !== null) {
      return match;
    }
  }
  return null;
}

/** Optional trailing parts: a time, `starting <date>`, and `until <date>`. */
interface Bounds {
  readonly time: TimeValue | null;
  readonly starting: PlainDate | null;
  readonly until: PlainDate | null;
}

/** Read one bound keyword and its date: `starting jan`, `from mar 3`, `until jun 1`, `ending friday`. */
function parseBound(
  words: readonly Word[],
  index: number,
  context: DateContext,
): Match<Partial<Bounds>> | null {
  const keyword = wordAt(words, index);
  const isStart = keyword === "starting" || keyword === "from";
  const isEnd = keyword === "until" || keyword === "ending";
  if (!isStart && !isEnd) {
    return null;
  }
  const date =
    parseDate(words, index + 1, context) ??
    parseMonthStart(words, index + 1, context);
  if (date === null) {
    return null;
  }
  return {
    value: isStart ? { starting: date.value } : { until: date.value },
    end: date.end,
  };
}

/** Read any mix of time and bounds after the pattern. */
function parseBounds(
  words: readonly Word[],
  index: number,
  context: DateContext,
): Match<Bounds> {
  let bounds: Bounds = { time: null, starting: null, until: null };
  let cursor = index;
  for (;;) {
    const time = bounds.time === null ? parseTime(words, cursor) : null;
    if (time !== null) {
      bounds = { ...bounds, time: time.value };
      cursor = time.end;
      continue;
    }
    const bound = parseBound(words, cursor, context);
    if (bound === null) {
      return { value: bounds, end: cursor };
    }
    bounds = { ...bounds, ...bound.value };
    cursor = bound.end;
  }
}

/** Read the `every` keyword or a shorthand, returning the basis and the index of the pattern. */
function parseLead(
  words: readonly Word[],
  index: number,
): {
  basis: RecurrenceRule["basis"];
  patternIndex: number;
  shorthand: Frequency | null;
} | null {
  const word = wordAt(words, index);
  const shorthand = SHORTHAND.get(word);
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
function chooseTime(pattern: Pattern, bounds: Bounds): TimeValue | null {
  if (bounds.time !== null) {
    return bounds.time;
  }
  return pattern.time === null
    ? null
    : { minutes: pattern.time, durationMinutes: null };
}

/** A recurrence phrase: `every`, `every!`, or a shorthand, then a pattern and optional bounds. */
export function parseRecurrence(
  words: readonly Word[],
  index: number,
  context: DateContext,
): Match<RecurrenceValue> | null {
  const lead = parseLead(words, index);
  if (lead === null) {
    return null;
  }
  const pattern =
    lead.shorthand === null
      ? parsePattern(words, lead.patternIndex)
      : {
          value: { ...EMPTY, frequency: lead.shorthand },
          end: lead.patternIndex,
        };
  if (pattern === null) {
    return null;
  }
  const bounds = parseBounds(words, pattern.end, context);
  const start = bounds.value.starting ?? context.today;
  const time = chooseTime(pattern.value, bounds.value);
  const rule: RecurrenceRule = {
    basis: lead.basis,
    frequency: pattern.value.frequency,
    interval: pattern.value.interval,
    weekdays: pattern.value.weekdays,
    monthDays: pattern.value.monthDays,
    nthWeekday: pattern.value.nthWeekday,
    month: pattern.value.month,
    anchor: formatIsoDate(start),
    until:
      bounds.value.until === null ? null : formatIsoDate(bounds.value.until),
  };
  const first = nextOccurrence(rule, start, true);
  if (first === null) {
    return null;
  }
  const hourly =
    rule.frequency === "hour" && time === null
      ? {
          minutes: (Math.ceil(context.nowMinutes / 60) * 60) % 1440,
          durationMinutes: null,
        }
      : time;
  return { value: { rule, first, time: hourly }, end: bounds.end };
}
