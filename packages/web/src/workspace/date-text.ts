/** @file How dates are written for a person: in the format they chose, or the one of their region. */

import {
  DatePattern,
  Dates,
  TimeOfDay,
  TimeZone,
  type Due,
  type PlainDate,
  type Weekday,
} from "@waymark/core";
import {
  AccountSettings,
  type NamedDateFormat,
  type WorkspaceState,
} from "@waymark/sync";

/** A way to write dates: one that has a name, or one a person spelled out. */
export type DateFormat = NamedDateFormat | DatePattern;

/** How urgent a date looks: colors carry meaning only (P6). */
export type DateTone = "overdue" | "today" | "soon" | "later";

/** Says how near a day is. */
export class DayNames {
  /** Two letters over a column of days: "Mo". */
  static weekdayInitials(date: PlainDate): string {
    return DatePattern.weekdayName(date, "long").slice(0, 2);
  }

  /** The tone of a date relative to today. */
  static toneOf(date: PlainDate, today: PlainDate): DateTone {
    const days = Dates.daysBetween(today, date);
    if (days < 0) {
      return "overdue";
    }
    if (days === 0) {
      return "today";
    }
    return days < 7 ? "soon" : "later";
  }

  /** Today, Tomorrow, or Yesterday; null for other days. */
  static nameOf(date: PlainDate, today: PlainDate): string | null {
    const names = new Map([
      [-1, "Yesterday"],
      [0, "Today"],
      [1, "Tomorrow"],
    ]);
    return names.get(Dates.daysBetween(today, date)) ?? null;
  }
}

/** The patterns one format is made of. */
interface Patterns {
  /** A day of this year. */
  readonly short: DatePattern;
  /** A day with its year. */
  readonly full: DatePattern;
  /** A day of this year with its weekday. */
  readonly named: DatePattern;
  /** A day with its year and its weekday. */
  readonly namedFull: DatePattern;
}

/** Writes dates in one format, and moments as they are in one time zone. A format that a person spelled out is written just so everywhere. */
export class DateText {
  readonly #patterns: Patterns;
  readonly #zone: TimeZone;

  constructor(format: DateFormat, zone: TimeZone) {
    this.#zone = zone;
    this.#patterns =
      format instanceof DatePattern
        ? { short: format, full: format, named: format, namedFull: format }
        : DateFormats.named[format];
  }

  /** The day a calendar's week starts on: Sunday where the month is written first. */
  get weekStart(): Weekday {
    return this.#patterns.full.startsWithMonth ? 0 : 1;
  }

  /** The pattern for a day with its weekday, for a person to start their own from. */
  get pattern(): DatePattern {
    return this.#patterns.named;
  }

  /** A day of this year: "Dec 17", "17 Dec", or "2026-12-17". */
  short(date: PlainDate): string {
    return this.#patterns.short.write(date);
  }

  /** A day with its year: "Dec 17, 2026". */
  full(date: PlainDate): string {
    return DateFormats.withYear(this.#patterns.full, date);
  }

  /** A day with its weekday, and its year when it is not the one given: "Thurs, Dec 17". */
  weekday(date: PlainDate, year = date.year): string {
    return date.year === year
      ? this.#patterns.named.write(date)
      : DateFormats.withYear(this.#patterns.namedFull, date);
  }

  /** The weekday and number above a calendar column, whose page names the month: "Thurs 17". */
  static column(date: PlainDate): string {
    return `${DatePattern.weekdayName(date, "short")} ${String(date.day)}`;
  }

  /** A day as seen from today: Today, Tomorrow, Friday, Jan 27, or Jan 27, 2028. */
  label(date: PlainDate, today: PlainDate): string {
    const days = Dates.daysBetween(today, date);
    if (days > 1 && days < 7) {
      return DatePattern.weekdayName(date, "long");
    }
    return (
      DayNames.nameOf(date, today) ??
      (date.year === today.year ? this.short(date) : this.full(date))
    );
  }

  /** The heading over a day's tasks: "Today · Thurs, Dec 17", or "Mon, Dec 21". */
  heading(date: PlainDate, today: PlainDate): string {
    const near = DayNames.nameOf(date, today);
    const day = this.weekday(date, today.year);
    return near === null ? day : `${near} · ${day}`;
  }

  /** A moment, where the account is: "Thurs, Dec 17, 2:05 PM". */
  moment(at: Date): string {
    const clock = at.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: this.#zone.name,
    });
    return `${this.weekday(this.dayOf(at))}, ${clock}`;
  }

  /** The date of a moment where the account is. */
  dayOf(at: Date): PlainDate {
    return this.#zone.local(at.getTime()).date;
  }

  /** The time of day of a moment where the account is, the short way: "2:05pm". */
  time(at: Date): string {
    return TimeOfDay.formatShort(this.#zone.local(at.getTime()).minutes);
  }

  /** The day of a moment: "Dec 17, 2026". */
  day(at: Date): string {
    return this.full(this.dayOf(at));
  }

  /** The due label on a task, with its time and whether it repeats. */
  due(
    due: Due,
    today: PlainDate,
  ): { text: string; tone: DateTone; recurring: boolean } {
    const date = Dates.parse(due.date);
    const time =
      due.time === null
        ? ""
        : ` ${TimeOfDay.formatShort(TimeOfDay.parse(due.time))}`;
    return {
      text: `${this.label(date, today)}${time}`,
      tone: DayNames.toneOf(date, today),
      recurring: due.recurrence !== null,
    };
  }
}

/** The ways to write a date. */
export class DateFormats {
  static readonly named: Readonly<Record<NamedDateFormat, Patterns>> = {
    "month-first": {
      short: DateFormats.#known("mmm d"),
      full: DateFormats.#known("mmm d, yyyy"),
      named: DateFormats.#known("ddd, mmm d"),
      namedFull: DateFormats.#known("ddd, mmm d, yyyy"),
    },
    "day-first": {
      short: DateFormats.#known("d mmm"),
      full: DateFormats.#known("d mmm yyyy"),
      named: DateFormats.#known("ddd d mmm"),
      namedFull: DateFormats.#known("ddd d mmm yyyy"),
    },
    iso: {
      short: DateFormats.#known("yyyy-mm-dd"),
      full: DateFormats.#known("yyyy-mm-dd"),
      named: DateFormats.#known("ddd yyyy-mm-dd"),
      namedFull: DateFormats.#known("ddd yyyy-mm-dd"),
    },
  };
  /** The format of the browser's own region. */
  static readonly regional = DateFormats.regionalFormat();

  /** Write a date with its year, also by a pattern that leaves it out. */
  static withYear(pattern: DatePattern, date: PlainDate): string {
    const text = pattern.write(date);
    return pattern.hasYear ? text : `${text} ${String(date.year)}`;
  }

  /** The format a language's region writes dates in. */
  static regionalFormat(language?: string): NamedDateFormat {
    const parts = new Intl.DateTimeFormat(language)
      .formatToParts(new Date(0))
      .map(({ type }) => type);
    if (parts.indexOf("year") < parts.indexOf("day")) {
      return "iso";
    }
    return parts.indexOf("month") < parts.indexOf("day")
      ? "month-first"
      : "day-first";
  }

  /** Writes dates in a format; moments are written as they are in the zone. */
  static textIn(format: DateFormat, zone = new TimeZone("UTC")): DateText {
    return new DateText(format, zone);
  }

  /** Writes dates the way an account wants them. */
  static textOf(state: WorkspaceState): DateText {
    return DateFormats.textIn(
      new AccountSettings(state).dateFormat() ?? DateFormats.regional,
      new AccountSettings(state).timeZone(),
    );
  }

  /** A pattern written in this file, so one that can be read. */
  static #known(text: string): DatePattern {
    const pattern = DatePattern.parse(text);
    if (pattern === null) {
      throw new Error(`Not a date pattern: ${text}`);
    }
    return pattern;
  }
}
