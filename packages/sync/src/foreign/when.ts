/** @file Dates and reminders as other task managers write them. */

import {
  Dates,
  DateText,
  TimeOfDay,
  TimeZone,
  type Due,
  type PlainDate,
  type RecurrenceRule,
  type Reminder,
} from "@waymark/core";

import { ForeignTasks } from "./list.ts";
import { RuleReader } from "./rule.ts";
import { ZoneNames } from "./zone-names.ts";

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

/** Reads dates as other apps write them. */
export class DueReader {
  static readonly #moment =
    /^(\d{4})-?(\d\d)-?(\d\d)(?:[T ]([01]\d|2[0-3]):?([0-5]\d)(?::?[0-5]\d(?:\.\d{1,9})?)?(Z|[+-]\d\d:?\d\d)?)?$/;
  static readonly #utc = new TimeZone("UTC");

  /** A day and time in words, or as it was written when it is neither. */
  static momentText(
    text: string,
    options: Pick<DueOptions, "zone" | "named">,
  ): string {
    const moment = DueReader.#readMoment(text, options);
    if (moment === null) {
      return text.trim();
    }
    const day = Dates.format(moment.date);
    return moment.time === null ? day : `${day} ${moment.time}`;
  }

  /** Read when something is due. What cannot be understood comes back in words. */
  static read(text: string, options: DueOptions): ReadDue {
    const { allDay = false, rule = "" } = options;
    const repeats = rule === "" ? "" : `Repeats: ${rule}`;
    const moment = DueReader.#readMoment(text, options);
    if (moment === null) {
      const due = text.trim() === "" ? "" : `Due: ${text.trim()}`;
      return { due: null, unread: ForeignTasks.below(due, [repeats]) };
    }
    const recurrence =
      rule === "" ? null : DueReader.#ruleOn(rule, text, moment.date, options);
    const time = allDay ? null : moment.time;
    const due = { date: Dates.format(moment.date), time, recurrence, text: "" };
    return {
      due: { ...due, text: DateText.due(due) },
      unread: ForeignTasks.below(recurrence === null ? repeats : "", [
        time === null ? "" : DueReader.#zoneLine(text, options),
      ]),
    };
  }

  /** The day and time at an instant; null when it is not one, as with an offset of 99 hours. */
  static #momentAt(instant: number, zone: TimeZone): Moment | null {
    if (!Number.isFinite(instant)) {
      return null;
    }
    const { date, minutes } = zone.local(instant);
    return { date, time: TimeOfDay.format(minutes) };
  }

  /** The instant of a local day and time with an offset such as `Z` or `+0100`. */
  static #instantOf(iso: string, minutes: number, offset: string): number {
    const colon = offset.replace(/^([+-]\d\d)(\d\d)$/, "$1:$2");
    return Date.parse(`${iso}T${TimeOfDay.format(minutes)}:00${colon}`);
  }

  /** A day such as `2027-03-01`; null when there is no such day. */
  static #dayOf(iso: string): PlainDate | null {
    try {
      return Dates.parse(iso);
    } catch {
      return null;
    }
  }

  /** A day and time such as `2027-03-01T09:00:00+0000` or `20270301`; null when it is not one. */
  static #readMoment(
    text: string,
    { zone, named = "" }: Pick<DueOptions, "zone" | "named">,
  ): Moment | null {
    const [, year, month, day, hour, minute, offset] =
      DueReader.#moment.exec(text.trim()) ?? [];
    const iso = [year, month, day].join("-");
    const date = DueReader.#dayOf(iso);
    if (date === null || hour === undefined) {
      return date === null ? null : { date, time: null };
    }
    const minutes = Number(hour) * 60 + Number(minute);
    if (offset !== undefined) {
      return DueReader.#momentAt(
        DueReader.#instantOf(iso, minutes, offset),
        zone,
      );
    }
    const from = ZoneNames.find(named) ?? zone;
    return from.name === zone.name
      ? { date, time: TimeOfDay.format(minutes) }
      : DueReader.#momentAt(from.instant(date, minutes), zone);
  }

  /** The time zone something was written in: the one the file names, UTC when it says so, or the account's. */
  static #sourceOf(text: string, { zone, named = "" }: DueOptions): TimeZone {
    const inUtc = /\d(?:Z|[+-]00:?00)$/i.test(text.trim());
    return ZoneNames.find(named) ?? (inUtc ? DueReader.#utc : zone);
  }

  /**
   * A rule for a day in one time zone, on a day in another; null when Waymark cannot say it. A
   * rule that names its days means those where it was made.
   */
  static #ruleOn(
    rule: string,
    text: string,
    date: PlainDate,
    options: DueOptions,
  ): RecurrenceRule | null {
    const there = DueReader.#readMoment(text, {
      ...options,
      zone: DueReader.#sourceOf(text, options),
    });
    const sameDay = there !== null && Dates.compare(there.date, date) === 0;
    return !sameDay && /;BY|^(?:RRULE:)?BY/i.test(rule)
      ? null
      : RuleReader.read(rule, date, (until) => {
          const end = DueReader.#readMoment(until, options);
          return end === null ? null : Dates.format(end.date);
        });
  }

  /** Names the time zone something was in when that is not known, or when it repeats in it. */
  static #zoneLine(text: string, options: DueOptions): string {
    const { zone, named = "", rule = "" } = options;
    const source = DueReader.#sourceOf(text, options);
    if (named !== "" && ZoneNames.find(named) === null) {
      return `Time zone: ${named}`;
    }
    // Clocks change on other days there, so the time of a repeat is not always right here.
    return rule !== "" && source.name !== zone.name
      ? `Time zone: ${source.name}`
      : "";
  }
}

/** Reminders read from a file. */
export interface ReadReminders {
  readonly reminders: readonly Reminder[];
  /** Those that Waymark cannot say, in words to keep; empty when there are none. */
  readonly unread: string;
}
