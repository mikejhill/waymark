/** @file Dates and reminders as other task managers write them. */

import {
  formatDue,
  formatIsoDate,
  formatTime,
  parseIsoDate,
  TimeZone,
  type Due,
  type PlainDate,
  type Reminder,
} from "@waymark/core";

import { readRule } from "./rule.js";

const MOMENT =
  /^(\d{4})-?(\d\d)-?(\d\d)(?:[T ](\d\d):?(\d\d)(?::?\d\d(?:\.\d{1,9})?)?(Z|[+-]\d\d:?\d\d)?)?$/;

const MAX_REMINDER_MINUTES = 525_600;

/** How to read a date. */
export interface DueOptions {
  /** The time zone to show instants in. */
  readonly zone: TimeZone;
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

/** A time zone by name, or another when the name is not known. */
export function zoneNamed(name: string, otherwise: TimeZone): TimeZone {
  try {
    return name === "" ? otherwise : new TimeZone(name);
  } catch {
    return otherwise;
  }
}

/** Move a time with an offset to a time zone. */
function inZone(
  day: string,
  time: string,
  offset: string,
  zone: TimeZone,
): Moment {
  const colon = offset.replace(/^([+-]\d\d)(\d\d)$/, "$1:$2");
  const local = zone.local(Date.parse(`${day}T${time}:00${colon}`));
  return { date: local.date, time: formatTime(local.minutes) };
}

/** A day and time such as `2027-03-01T09:00:00+0000` or `20270301`; null when it is not one. */
function readMoment(text: string, zone: TimeZone): Moment | null {
  const match = MOMENT.exec(text.trim());
  if (match === null) {
    return null;
  }
  const [, year = "", month = "", day = "", hour, minute, offset] = match;
  const iso = `${year}-${month}-${day}`;
  try {
    const date = parseIsoDate(iso);
    if (hour === undefined || minute === undefined) {
      return { date, time: null };
    }
    // Reading it back turns down times such as 25:00.
    const time = formatTime(Number(hour) * 60 + Number(minute));
    return offset === undefined
      ? { date, time }
      : inZone(iso, time, offset, zone);
  } catch {
    return null;
  }
}

/** Read when something is due. What cannot be understood comes back in words. */
export function readDue(text: string, options: DueOptions): ReadDue {
  const { zone, allDay = false, rule = "" } = options;
  const repeats = rule === "" ? "" : `Repeats: ${rule}`;
  if (text.trim() === "") {
    return { due: null, unread: repeats };
  }
  const moment = readMoment(text, zone);
  if (moment === null) {
    const due = `Due: ${text.trim()}`;
    return { due: null, unread: repeats === "" ? due : `${due}\n${repeats}` };
  }
  const recurrence =
    rule === ""
      ? null
      : readRule(rule, moment.date, (until) => {
          const end = readMoment(until, zone);
          return end === null ? null : formatIsoDate(end.date);
        });
  const due = {
    date: formatIsoDate(moment.date),
    time: allDay ? null : moment.time,
    recurrence,
    text: "",
  };
  return {
    due: { ...due, text: formatDue(due) },
    unread: recurrence === null ? repeats : "",
  };
}

/** The minutes before something is due that a reminder stands for, or null when it is after. */
function minutesBefore(text: string): number | null {
  const match =
    /^(?:TRIGGER:)?(-?)P(?:(\d{1,4})D)?(?:T(?:(\d{1,4})H)?(?:(\d{1,6})M)?(?:\d{1,6}S)?)?$/.exec(
      text,
    );
  if (match === null) {
    return null;
  }
  const [, sign, days = 0, hours = 0, rest = 0] = match;
  const minutes = Number(days) * 1440 + Number(hours) * 60 + Number(rest);
  const usable = sign === "-" || minutes === 0;
  return usable && minutes <= MAX_REMINDER_MINUTES ? minutes : null;
}

/** Reminders such as `TRIGGER:-PT30M` or `-P1DT2H`; those after the due time are left out. */
export function readReminders(text: string): Reminder[] {
  return text.split(/[\s,]+/).flatMap((item): Reminder[] => {
    const minutes = minutesBefore(item);
    return minutes === null ? [] : [{ kind: "before", minutes }];
  });
}
