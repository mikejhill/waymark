/** @file Dates and reminders as other task managers write them. */

import {
  compareDates,
  formatDue,
  formatIsoDate,
  formatTime,
  parseIsoDate,
  TimeZone,
  type Due,
  type PlainDate,
  type RecurrenceRule,
  type Reminder,
} from "@waymark/core";

import { below } from "./list.js";
import { readRule } from "./rule.js";

const MOMENT =
  /^(\d{4})-?(\d\d)-?(\d\d)(?:[T ]([01]\d|2[0-3]):?([0-5]\d)(?::?[0-5]\d(?:\.\d{1,9})?)?(Z|[+-]\d\d:?\d\d)?)?$/;

const MAX_REMINDER_MINUTES = 525_600;

/** How many reminders a task can have. */
const MAX_REMINDERS = 20;

/** How to read a date. */
export interface DueOptions {
  /** The time zone to show instants in. */
  readonly zone: TimeZone;
  /** The name of the time zone the file says it is in; empty when it says none. */
  readonly named?: string;
  /** Leave the time out. */
  readonly allDay?: boolean;
  /** How it repeats, as an iCalendar rule; empty when it does not. */
  readonly rule?: string;
}

/** A date read from a file. */
export interface ReadDue {
  readonly due: Due | null;
  /** What could not be understood, in words to keep; empty when everything was. */
  readonly unread: string;
}

/** A day, with a time when there is one. */
interface Moment {
  readonly date: PlainDate;
  readonly time: string | null;
}

const UTC = new TimeZone("UTC");

/** The longest name of a time zone worth looking up. */
const MAX_ZONE_NAME = 200;

/** Zones by the names files give them. Making one is slow, and a file names its zone in every line. */
const ZONES = new Map<string, TimeZone | null>();

/** More than there are, so only a file that makes names up reaches it. */
const MAX_ZONES = 1000;

/** Look a time zone up by name. */
function findZone(name: string): TimeZone | null {
  const parts = name.split("/");
  // Some apps put a path of their own before the zone's name.
  for (const part of [
    name,
    parts.slice(-3).join("/"),
    parts.slice(-2).join("/"),
  ]) {
    try {
      return new TimeZone(part);
    } catch {
      // Not a zone; a shorter name may be.
    }
  }
  return null;
}

/** A time zone by name, or null when the name is not known. */
export function zoneNamed(name: string): TimeZone | null {
  if (name === "" || name.length > MAX_ZONE_NAME) {
    return null;
  }
  const known = ZONES.get(name);
  if (known !== undefined) {
    return known;
  }
  if (ZONES.size >= MAX_ZONES) {
    ZONES.clear();
  }
  const zone = findZone(name);
  ZONES.set(name, zone);
  return zone;
}

/** The day and time at an instant; null when it is not one, as with an offset of 99 hours. */
function momentAt(instant: number, zone: TimeZone): Moment | null {
  if (!Number.isFinite(instant)) {
    return null;
  }
  const { date, minutes } = zone.local(instant);
  return { date, time: formatTime(minutes) };
}

/** The instant of a local day and time with an offset such as `Z` or `+0100`. */
function instantOf(iso: string, minutes: number, offset: string): number {
  const colon = offset.replace(/^([+-]\d\d)(\d\d)$/, "$1:$2");
  return Date.parse(`${iso}T${formatTime(minutes)}:00${colon}`);
}

/** A day such as `2027-03-01`; null when there is no such day. */
function dayOf(iso: string): PlainDate | null {
  try {
    return parseIsoDate(iso);
  } catch {
    return null;
  }
}

/** A day and time such as `2027-03-01T09:00:00+0000` or `20270301`; null when it is not one. */
function readMoment(
  text: string,
  { zone, named = "" }: Pick<DueOptions, "zone" | "named">,
): Moment | null {
  const [, year, month, day, hour, minute, offset] =
    MOMENT.exec(text.trim()) ?? [];
  const iso = [year, month, day].join("-");
  const date = dayOf(iso);
  if (date === null || hour === undefined) {
    return date === null ? null : { date, time: null };
  }
  const minutes = Number(hour) * 60 + Number(minute);
  if (offset !== undefined) {
    return momentAt(instantOf(iso, minutes, offset), zone);
  }
  const from = zoneNamed(named) ?? zone;
  return from.name === zone.name
    ? { date, time: formatTime(minutes) }
    : momentAt(from.instant(date, minutes), zone);
}

/** A day and time in words, or as it was written when it is neither. */
export function momentText(
  text: string,
  options: Pick<DueOptions, "zone" | "named">,
): string {
  const moment = readMoment(text, options);
  if (moment === null) {
    return text.trim();
  }
  const day = formatIsoDate(moment.date);
  return moment.time === null ? day : `${day} ${moment.time}`;
}

/** The time zone something was written in: the one the file names, UTC when it says so, or the account's. */
function sourceOf(text: string, { zone, named = "" }: DueOptions): TimeZone {
  const inUtc = /T.*(?:Z|[+-]00:?00)$/i.test(text.trim());
  return zoneNamed(named) ?? (inUtc ? UTC : zone);
}

/**
 * A rule for a day in one time zone, on a day in another; null when Waymark cannot say it. A
 * rule that names its days means those where it was made.
 */
function ruleOn(
  rule: string,
  text: string,
  date: PlainDate,
  options: DueOptions,
): RecurrenceRule | null {
  const there = readMoment(text, {
    ...options,
    zone: sourceOf(text, options),
  });
  const sameDay = there !== null && compareDates(there.date, date) === 0;
  return !sameDay && /;BY|^(?:RRULE:)?BY/i.test(rule)
    ? null
    : readRule(rule, date, (until) => {
        const end = readMoment(until, options);
        return end === null ? null : formatIsoDate(end.date);
      });
}

/** Names the time zone something was in when that is not known, or when it repeats in it. */
function zoneLine(text: string, options: DueOptions): string {
  const { zone, named = "", rule = "" } = options;
  const source = sourceOf(text, options);
  if (named !== "" && zoneNamed(named) === null) {
    return `Time zone: ${named}`;
  }
  // Clocks change on other days there, so the time of a repeat is not always right here.
  return rule !== "" && source.name !== zone.name
    ? `Time zone: ${source.name}`
    : "";
}

/** Read when something is due. What cannot be understood comes back in words. */
export function readDue(text: string, options: DueOptions): ReadDue {
  const { allDay = false, rule = "" } = options;
  const repeats = rule === "" ? "" : `Repeats: ${rule}`;
  const moment = readMoment(text, options);
  if (moment === null) {
    const due = text.trim() === "" ? "" : `Due: ${text.trim()}`;
    return { due: null, unread: below(due, [repeats]) };
  }
  const recurrence =
    rule === "" ? null : ruleOn(rule, text, moment.date, options);
  const time = allDay ? null : moment.time;
  const due = { date: formatIsoDate(moment.date), time, recurrence, text: "" };
  return {
    due: { ...due, text: formatDue(due) },
    unread: below(recurrence === null ? repeats : "", [
      time === null ? "" : zoneLine(text, options),
    ]),
  };
}

/** Reminders read from a file. */
export interface ReadReminders {
  readonly reminders: readonly Reminder[];
  /** Those that Waymark cannot say, in words to keep; empty when there are none. */
  readonly unread: string;
}

/** A length of time such as `-P1DT2H`, with a group for its sign and for each unit. */
const LENGTH =
  /^(?:TRIGGER:)?([+-]?)P(?:(\d{1,3})W)?(?:(\d{1,4})D)?(?:T(?:(\d{1,4})H)?(?:(\d{1,6})M)?(?:(\d{1,8})S)?)?$/i;

/** The minutes in each unit of a length of time. */
const UNITS = [10_080, 1440, 60, 1, 1 / 60];

/** The minutes before something is due that a reminder stands for, or null when it is after. */
function minutesBefore(text: string): number | null {
  const match = LENGTH.exec(text);
  if (match === null) {
    return null;
  }
  const [, sign, ...counts] = match;
  const minutes = UNITS.reduce(
    (sum, unit, index) => sum + Number(counts[index] ?? 0) * unit,
    0,
  );
  const usable = sign === "-" || minutes === 0;
  return usable && Number.isInteger(minutes) && minutes <= MAX_REMINDER_MINUTES
    ? minutes
    : null;
}

/** Read reminders such as `TRIGGER:-PT30M` or `-P1DT2H`. Those after the due time stay as text. */
export function readReminders(texts: readonly string[]): ReadReminders {
  const reminders = new Map<number, Reminder>();
  const unread: string[] = [];
  for (const text of new Set(texts)) {
    const minutes = minutesBefore(text);
    if (minutes === null || reminders.size === MAX_REMINDERS) {
      unread.push(text);
    } else {
      reminders.set(minutes, { kind: "before", minutes });
    }
  }
  return {
    reminders: [...reminders.values()],
    unread: unread.length === 0 ? "" : `Reminders: ${unread.join(", ")}`,
  };
}
