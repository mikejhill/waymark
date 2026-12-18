/** @file Local dates and times in a named time zone, as instants and back. */

import { plainDate, toEpochDay, type PlainDate } from "./plain-date.js";

const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;

/** An IANA time zone, such as `America/New_York`. */
export class TimeZone {
  readonly name: string;
  readonly #format: Intl.DateTimeFormat;

  /**
   * Use a zone by its IANA name.
   * @throws RangeError when the name is unknown.
   */
  constructor(name: string) {
    this.name = name;
    this.#format = new Intl.DateTimeFormat("en-US", {
      timeZone: name,
      calendar: "gregory",
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    });
  }

  /** The local date and minutes since midnight at an instant. */
  local(instant: number): {
    readonly date: PlainDate;
    readonly minutes: number;
  } {
    const parts = new Map(
      this.#format
        .formatToParts(instant)
        .map((part) => [part.type, Number(part.value)]),
    );
    const part = (type: Intl.DateTimeFormatPartTypes): number =>
      parts.get(type) ?? 0;
    return {
      date: plainDate(part("year"), part("month"), part("day")),
      minutes: part("hour") * 60 + part("minute"),
    };
  }

  /**
   * The instant of a local date and time, in milliseconds since 1970. A time skipped when
   * clocks go forward moves past the gap; a time that happens twice is the first one.
   */
  instant(date: PlainDate, minutes: number): number {
    const wall = toEpochDay(date) * MS_PER_DAY + minutes * MS_PER_MINUTE;
    const before = wall - this.#offset(wall - MS_PER_DAY);
    const after = wall - this.#offset(wall + MS_PER_DAY);
    const exact = [before, after]
      .sort((a, b) => a - b)
      .find((candidate) => candidate + this.#offset(candidate) === wall);
    return exact ?? before;
  }

  /** Local time minus UTC at an instant, in milliseconds. */
  #offset(instant: number): number {
    const { date, minutes } = this.local(instant);
    const wall = toEpochDay(date) * MS_PER_DAY + minutes * MS_PER_MINUTE;
    return wall - Math.floor(instant / MS_PER_MINUTE) * MS_PER_MINUTE;
  }
}
