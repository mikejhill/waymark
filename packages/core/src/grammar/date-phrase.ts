/** @file Grammar rules for date and time phrases: "tomorrow", "next friday", "jan 27 at 5pm", "in 3 days". */

import {
  addDays,
  addMonths,
  compareDates,
  daysInMonth,
  endOfMonth,
  nextWeekdayOnOrAfter,
  plainDate,
  startOfWeek,
  type DatePattern,
  type PlainDate,
  type Weekday,
} from "../dates/index.js";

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

/** A time of day, with a duration when it was written as a range such as `2pm-4pm`. */
export interface TimeValue {
  readonly minutes: number;
  readonly durationMinutes: number | null;
}

/** A date with an optional time. */
export interface DateTimeValue {
  readonly date: PlainDate;
  readonly time: TimeValue | null;
}

/** A grammar rule: match at `index` or return null. */
type Rule<T> = (
  words: readonly Word[],
  index: number,
  context: DateContext,
) => Match<T> | null;

const TWELVE_HOUR = /^(\d{1,2})(?::([0-5]\d))?(am|pm|a|p)$/;
const TWENTY_FOUR_HOUR = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const ISO_DATE = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/;
const NUMERIC_DATE = /^(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2}|\d{4}))?$/;
/** With hyphens only when the year is whole: `3-4` counts something, and `10-12-14` may. */
const HYPHEN_DATE = /^(\d{1,2})-(\d{1,2})-(\d{4})$/;

/** Return the first rule result that matches at `index`. */
function firstOf<T>(
  rules: readonly Rule<T>[],
  words: readonly Word[],
  index: number,
  context: DateContext,
): Match<T> | null {
  for (const rule of rules) {
    const match = rule(words, index, context);
    if (match !== null) {
      return match;
    }
  }
  return null;
}

// ---------------------------------------------------------------- times

/** Convert a 12-hour clock reading to minutes since midnight. */
function twelveHour(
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
function clockWord(word: string): number | null {
  if (word === "noon" || word === "midday") {
    return 720;
  }
  if (word === "midnight") {
    return 0;
  }
  const twelve = TWELVE_HOUR.exec(word);
  if (twelve !== null) {
    return twelveHour(
      Number(twelve[1]),
      Number(twelve[2] ?? 0),
      twelve[3] ?? "",
    );
  }
  const twentyFour = TWENTY_FOUR_HOUR.exec(word);
  return twentyFour === null
    ? null
    : Number(twentyFour[1]) * 60 + Number(twentyFour[2]);
}

/** Read `2pm-4pm` as a start time and a duration. */
function timeRange(word: string): TimeValue | null {
  const parts = word.split("-");
  if (parts.length !== 2) {
    return null;
  }
  const start = clockWord(parts[0] ?? "");
  const end = clockWord(parts[1] ?? "");
  if (start === null || end === null || end <= start) {
    return null;
  }
  return { minutes: start, durationMinutes: end - start };
}

/** A time, with an optional leading "at": `at 5pm`, `5 pm`, `17:00`, `at 9`, `2pm-4pm`. */
export function parseTime(
  words: readonly Word[],
  index: number,
): Match<TimeValue> | null {
  const hasAt = wordAt(words, index) === "at";
  const at = hasAt ? index + 1 : index;
  const word = wordAt(words, at);
  const range = timeRange(word);
  if (range !== null) {
    return { value: range, end: at + 1 };
  }
  const clock = clockWord(word);
  if (clock !== null) {
    return { value: { minutes: clock, durationMinutes: null }, end: at + 1 };
  }
  const next = wordAt(words, at + 1);
  if (/^\d{1,2}$/.test(word) && /^(am|pm)$/.test(next)) {
    const minutes = twelveHour(Number(word), 0, next);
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

// ---------------------------------------------------------------- relative dates

/** Days from today, by word. */
const DAY_OFFSETS: ReadonlyMap<string, number> = new Map([
  ["today", 0],
  ["tod", 0],
  ["tonight", 0],
  ["tomorrow", 1],
  ["tom", 1],
  ["tmr", 1],
  ["yesterday", -1],
]);

/** `today`, `tod`, `tomorrow`, `tom`, `tmr`, `yesterday`. */
const relativeDay: Rule<PlainDate> = (words, index, { today }) => {
  const offset = DAY_OFFSETS.get(wordAt(words, index));
  return offset === undefined
    ? null
    : { value: addDays(today, offset), end: index + 1 };
};

/** A weekday name: the next such day, today included. */
const weekdayName: Rule<PlainDate> = (words, index, { today }) => {
  const day = WEEKDAY_NAMES.get(wordAt(words, index));
  return day === undefined
    ? null
    : { value: nextWeekdayOnOrAfter(today, day), end: index + 1 };
};

/** `next week`, `next month`, `next year`, `next weekend`, `next friday`. */
const nextPeriod: Rule<PlainDate> = (words, index, context) => {
  if (wordAt(words, index) !== "next") {
    return null;
  }
  const { today, weekStart } = context;
  const word = wordAt(words, index + 1);
  const thisWeek = startOfWeek(today, weekStart);
  const day = WEEKDAY_NAMES.get(word);
  const candidates = new Map([
    ["week", addDays(thisWeek, 7)],
    ["weekend", addDays(nextWeekdayOnOrAfter(today, 6), 7)],
    ["month", plainDate(today.year, today.month + 1, 1)],
    ["year", plainDate(today.year + 1, 1, 1)],
  ]);
  const value =
    day === undefined
      ? candidates.get(word)
      : nextWeekdayOnOrAfter(addDays(thisWeek, 7), day);
  return value === undefined ? null : { value, end: index + 2 };
};

/** `this weekend`, `this friday`. */
const thisPeriod: Rule<PlainDate> = (words, index, { today }) => {
  if (wordAt(words, index) !== "this") {
    return null;
  }
  const word = wordAt(words, index + 1);
  const day = word === "weekend" ? 6 : WEEKDAY_NAMES.get(word);
  return day === undefined
    ? null
    : { value: nextWeekdayOnOrAfter(today, day), end: index + 2 };
};

/** Add `count` units to a date. */
export function addUnits(
  date: PlainDate,
  count: number,
  unit: string,
): PlainDate | null {
  switch (UNIT_NAMES.get(unit)) {
    case "day":
      return addDays(date, count);
    case "week":
      return addDays(date, count * 7);
    case "month":
      return addMonths(date, count);
    case "year":
      return addMonths(date, count * 12);
    case "hour":
    case undefined:
      return null;
  }
}

/** Templates count from their first day, which can be years before their last. */
const MOST_DAYS = 99_999;

/** `in 3 days`, `in a week`, `in 2 months`. */
const inPeriod: Rule<PlainDate> = (words, index, { today }) => {
  if (wordAt(words, index) !== "in") {
    return null;
  }
  const unit = wordAt(words, index + 2);
  const most = UNIT_NAMES.get(unit) === "day" ? MOST_DAYS : undefined;
  const count = parseCount(wordAt(words, index + 1), most);
  const value = count === null ? null : addUnits(today, count, unit);
  return value === null ? null : { value, end: index + 3 };
};

/** `3 days from now`. */
const fromNow: Rule<PlainDate> = (words, index, { today }) => {
  const count = parseCount(wordAt(words, index));
  const fromWords =
    wordAt(words, index + 2) === "from" && wordAt(words, index + 3) === "now";
  if (count === null || !fromWords) {
    return null;
  }
  const value = addUnits(today, count, wordAt(words, index + 1));
  return value === null ? null : { value, end: index + 4 };
};

/** `end of month`, `eom`. */
const endOfMonthPhrase: Rule<PlainDate> = (words, index, { today }) => {
  if (wordAt(words, index) === "eom") {
    return { value: endOfMonth(today), end: index + 1 };
  }
  const phrase = [0, 1, 2].map((offset) => wordAt(words, index + offset));
  return phrase.join(" ") === "end of month"
    ? { value: endOfMonth(today), end: index + 3 }
    : null;
};

// ---------------------------------------------------------------- absolute dates

/** Build a date if the day exists in that month. */
function realDate(year: number, month: number, day: number): PlainDate | null {
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return null;
  }
  return { year, month, day };
}

/** The next date with this month and day on or after today, or in `year` when given. */
function upcoming(
  month: number,
  day: number,
  year: number | null,
  today: PlainDate,
): PlainDate | null {
  if (year !== null) {
    return realDate(year, month, day);
  }
  // February 29 is up to eight years away, across a century that is not a leap year.
  for (let ahead = 0; ahead <= 8; ahead++) {
    const date = realDate(today.year + ahead, month, day);
    if (date !== null && compareDates(date, today) >= 0) {
      return date;
    }
  }
  return null;
}

/** Read a day of the month written as `27` or `27th`. */
function dayNumber(word: string): number | null {
  if (/^\d{1,2}$/.test(word)) {
    return Number(word);
  }
  const ordinal = parseOrdinal(word);
  return ordinal !== null && ordinal > 0 ? ordinal : null;
}

/** Read an optional four-digit year at `index`, also after a comma. */
function optionalYear(
  words: readonly Word[],
  index: number,
): Match<number | null> {
  const at = wordAt(words, index) === "," ? index + 1 : index;
  const word = wordAt(words, at);
  return /^\d{4}$/.test(word)
    ? { value: Number(word), end: at + 1 }
    : { value: null, end: index };
}

/** More words than any written date has. */
const LONGEST_DATE = 20;

/** A date just as the person's own format writes it. */
const ownFormat: Rule<PlainDate> = (words, index, { today, datePattern }) => {
  if (datePattern === undefined) {
    return null;
  }
  let text = "";
  let before: Word | undefined;
  const ends = new Map<number, number>();
  for (const [offset, word] of words
    .slice(index, index + LONGEST_DATE)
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
  const value = upcoming(written.month, written.day, written.year, today);
  return value === null ? null : { value, end };
};

/** `jan 27`, `january 27th 2027`. */
const monthDay: Rule<PlainDate> = (words, index, { today }) => {
  const month = MONTH_NAMES.get(wordAt(words, index));
  const day = dayNumber(wordAt(words, index + 1));
  if (month === undefined || day === null) {
    return null;
  }
  const year = optionalYear(words, index + 2);
  const value = upcoming(month, day, year.value, today);
  return value === null ? null : { value, end: year.end };
};

/** `27 jan`, `27th january 2027`. */
const dayMonth: Rule<PlainDate> = (words, index, { today }) => {
  const day = dayNumber(wordAt(words, index));
  const month = MONTH_NAMES.get(wordAt(words, index + 1));
  if (month === undefined || day === null) {
    return null;
  }
  const year = optionalYear(words, index + 2);
  const value = upcoming(month, day, year.value, today);
  return value === null ? null : { value, end: year.end };
};

/** `mid january`: the 15th. */
const midMonth: Rule<PlainDate> = (words, index, { today }) => {
  const month = MONTH_NAMES.get(wordAt(words, index + 1));
  if (wordAt(words, index) !== "mid" || month === undefined) {
    return null;
  }
  const value = upcoming(month, 15, null, today);
  return value === null ? null : { value, end: index + 2 };
};

/** `2027-01-27`, also with slashes or dots. */
const isoDate: Rule<PlainDate> = (words, index) => {
  const match = ISO_DATE.exec(wordAt(words, index));
  if (match === null) {
    return null;
  }
  const value = realDate(Number(match[1]), Number(match[3]), Number(match[4]));
  return value === null ? null : { value, end: index + 1 };
};

/** `27/01`, `01/27/2027`, read by the date order setting. */
const numericDate: Rule<PlainDate> = (words, index, { today, dateOrder }) => {
  const word = wordAt(words, index);
  const match = NUMERIC_DATE.exec(word) ?? HYPHEN_DATE.exec(word);
  if (match === null) {
    return null;
  }
  const first = Number(match[1]);
  const second = Number(match[2]);
  const [month, day] = dateOrder === "mdy" ? [first, second] : [second, first];
  const rawYear = match[3];
  const year =
    rawYear === undefined
      ? null
      : Number(rawYear.length === 2 ? `20${rawYear}` : rawYear);
  const value = upcoming(month, day, year, today);
  return value === null ? null : { value, end: index + 1 };
};

/** True for "the first snow" and "the second draft", where the ordinal counts things, not days. */
function countsThings(ordinal: string, next: string): boolean {
  return /^[a-z]+$/.test(ordinal) && /^[a-z]+$/.test(next) && next !== "at";
}

/** `the 27th`: the next date with that day of the month. */
const theOrdinal: Rule<PlainDate> = (words, index, { today }) => {
  const day = dayNumber(wordAt(words, index + 1));
  if (
    wordAt(words, index) !== "the" ||
    day === null ||
    countsThings(wordAt(words, index + 1), wordAt(words, index + 2))
  ) {
    return null;
  }
  for (let months = 0; months < 12; months++) {
    const month = addMonths({ ...today, day: 1 }, months);
    const value = realDate(month.year, month.month, day);
    if (value !== null && compareDates(value, today) >= 0) {
      return { value, end: index + 2 };
    }
  }
  return null;
};

const DATE_RULES: readonly Rule<PlainDate>[] = [
  ownFormat,
  relativeDay,
  nextPeriod,
  thisPeriod,
  inPeriod,
  fromNow,
  endOfMonthPhrase,
  midMonth,
  monthDay,
  dayMonth,
  isoDate,
  numericDate,
  theOrdinal,
  weekdayName,
];

/** A date phrase, with an optional leading "on". */
export function parseDate(
  words: readonly Word[],
  index: number,
  context: DateContext,
): Match<PlainDate> | null {
  const start = wordAt(words, index) === "on" ? index + 1 : index;
  return firstOf(DATE_RULES, words, start, context);
}

/** A month name on its own, as the first of that month: used after "starting". */
export function parseMonthStart(
  words: readonly Word[],
  index: number,
  { today }: DateContext,
): Match<PlainDate> | null {
  const month = MONTH_NAMES.get(wordAt(words, index));
  if (month === undefined) {
    return null;
  }
  const value = upcoming(month, 1, null, today);
  return value === null ? null : { value, end: index + 1 };
}

/** A date followed by an optional time: `tomorrow at 5pm`. */
function dateThenTime(
  words: readonly Word[],
  index: number,
  context: DateContext,
): Match<DateTimeValue> | null {
  const date = parseDate(words, index, context);
  if (date === null) {
    return null;
  }
  const time = parseTime(words, date.end);
  return {
    value: { date: date.value, time: time?.value ?? null },
    end: time?.end ?? date.end,
  };
}

/** A date, a time, or both in either order: `tomorrow at 5pm`, `5pm friday`, `at noon`. */
export function parseDateTime(
  words: readonly Word[],
  index: number,
  context: DateContext,
): Match<DateTimeValue> | null {
  const dated = dateThenTime(words, index, context);
  if (dated !== null) {
    return dated;
  }
  const time = parseTime(words, index);
  if (time === null) {
    return null;
  }
  const after = parseDate(words, time.end, context);
  return {
    value: { date: after?.value ?? context.today, time: time.value },
    end: after?.end ?? time.end,
  };
}
