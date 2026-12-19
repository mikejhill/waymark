/** @file How dates are written for a person: in the format they chose, or the one of their region. */

import {
  daysBetween,
  formatIsoDate,
  formatTimeShort,
  parseIsoDate,
  parseTime,
  weekday,
  type Due,
  type PlainDate,
  type Weekday,
} from "@waymark/core";
import { localDate, type WorkspaceState } from "@waymark/sync";

/** The ways to write a date. */
export type DateFormat = "month-first" | "day-first" | "iso";

/** How urgent a date looks: colors carry meaning only (P6). */
export type DateTone = "overdue" | "today" | "soon" | "later";

const WEEKDAYS = [
  ["Sunday", "Sun"],
  ["Monday", "Mon"],
  ["Tuesday", "Tues"],
  ["Wednesday", "Wed"],
  ["Thursday", "Thurs"],
  ["Friday", "Fri"],
  ["Saturday", "Sat"],
] as const;

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** A time of day, as the device writes it. */
const CLOCK = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

/** Two letters over a column of days: "Mo". */
export function weekdayInitials(date: PlainDate): string {
  return WEEKDAYS[weekday(date)][0].slice(0, 2);
}

/** A month's short name: "Dec". */
export function monthName(date: PlainDate): string {
  return MONTHS[date.month - 1] ?? "";
}

/** The tone of a date relative to today. */
export function dateTone(date: PlainDate, today: PlainDate): DateTone {
  const days = daysBetween(today, date);
  if (days < 0) {
    return "overdue";
  }
  if (days === 0) {
    return "today";
  }
  return days < 7 ? "soon" : "later";
}

/** Today, Tomorrow, or Yesterday; null for other days. */
function nearDay(date: PlainDate, today: PlainDate): string | null {
  const names = new Map([
    [-1, "Yesterday"],
    [0, "Today"],
    [1, "Tomorrow"],
  ]);
  return names.get(daysBetween(today, date)) ?? null;
}

/** Writes dates in one format. */
export class DateText {
  readonly #format: DateFormat;

  constructor(format: DateFormat) {
    this.#format = format;
  }

  /** The day a calendar's week starts on: Sunday where the month is written first. */
  get weekStart(): Weekday {
    return this.#format === "month-first" ? 0 : 1;
  }

  /** A day of this year: "Dec 17", "17 Dec", or "2026-12-17". */
  short(date: PlainDate): string {
    switch (this.#format) {
      case "month-first":
        return `${monthName(date)} ${String(date.day)}`;
      case "day-first":
        return `${String(date.day)} ${monthName(date)}`;
      case "iso":
        return formatIsoDate(date);
    }
  }

  /** A day with its year: "Dec 17, 2026". */
  full(date: PlainDate): string {
    switch (this.#format) {
      case "month-first":
        return `${this.short(date)}, ${String(date.year)}`;
      case "day-first":
        return `${this.short(date)} ${String(date.year)}`;
      case "iso":
        return this.short(date);
    }
  }

  /** A day with its weekday, and its year when it is not the one given: "Thurs, Dec 17". */
  weekday(date: PlainDate, year = date.year): string {
    const name = WEEKDAYS[weekday(date)][1];
    const rest = date.year === year ? this.short(date) : this.full(date);
    return `${name}${this.#format === "month-first" ? "," : ""} ${rest}`;
  }

  /** The weekday and number above a calendar column, whose page names the month: "Thurs 17". */
  column(date: PlainDate): string {
    return `${WEEKDAYS[weekday(date)][1]} ${String(date.day)}`;
  }

  /** A day as seen from today: Today, Tomorrow, Friday, Jan 27, or Jan 27, 2028. */
  label(date: PlainDate, today: PlainDate): string {
    const days = daysBetween(today, date);
    if (days > 1 && days < 7) {
      return WEEKDAYS[weekday(date)][0];
    }
    return (
      nearDay(date, today) ??
      (date.year === today.year ? this.short(date) : this.full(date))
    );
  }

  /** The heading over a day's tasks: "Today · Thurs, Dec 17", or "Mon, Dec 21". */
  heading(date: PlainDate, today: PlainDate): string {
    const near = nearDay(date, today);
    const day = this.weekday(date, today.year);
    return near === null ? day : `${near} · ${day}`;
  }

  /** A moment, in the reader's own time: "Thurs, Dec 17, 2:05 PM". */
  moment(at: Date): string {
    return `${this.weekday(localDate(at))}, ${CLOCK.format(at)}`;
  }

  /** The day of a moment: "Dec 17, 2026". */
  day(at: Date): string {
    return this.full(localDate(at));
  }

  /** The due label on a task, with its time and whether it repeats. */
  due(
    due: Due,
    today: PlainDate,
  ): { text: string; tone: DateTone; recurring: boolean } {
    const date = parseIsoDate(due.date);
    const time =
      due.time === null ? "" : ` ${formatTimeShort(parseTime(due.time))}`;
    return {
      text: `${this.label(date, today)}${time}`,
      tone: dateTone(date, today),
      recurring: due.recurrence !== null,
    };
  }
}

/** The format a language's region writes dates in. */
export function regionalFormat(language?: string): DateFormat {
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

const WRITERS: Readonly<Record<DateFormat, DateText>> = {
  "month-first": new DateText("month-first"),
  "day-first": new DateText("day-first"),
  iso: new DateText("iso"),
};

/** The format of the browser's own region. */
export const REGIONAL_FORMAT = regionalFormat();

/** Writes dates in a format. */
export function dateTextIn(format: DateFormat): DateText {
  return WRITERS[format];
}

/** The format an account chose, or null while it follows the region. */
export function chosenFormat(state: WorkspaceState): DateFormat | null {
  const setting = state.setting.get("dateFormat");
  const value = setting?.deletedAt === null ? setting.value : "";
  return value === "month-first" || value === "day-first" || value === "iso"
    ? value
    : null;
}

/** Writes dates the way an account wants them. */
export function dateTextOf(state: WorkspaceState): DateText {
  return WRITERS[chosenFormat(state) ?? REGIONAL_FORMAT];
}
