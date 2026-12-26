/** @file Finds real days for the numbers people write. */

import { Dates, type PlainDate } from "../dates/index.ts";
import { UNIT_NAMES } from "./words.ts";

/** Finds real days for written numbers. */
export class CalendarDates {
  /** Templates count from their first day, which can be years before their last. */
  static readonly mostDays = 99_999;

  /** Add `count` units to a date. */
  static addUnits(
    date: PlainDate,
    count: number,
    unit: string,
  ): PlainDate | null {
    switch (UNIT_NAMES.get(unit)) {
      case "day":
        return Dates.addDays(date, count);
      case "week":
        return Dates.addDays(date, count * 7);
      case "month":
        return Dates.addMonths(date, count);
      case "year":
        return Dates.addMonths(date, count * 12);
      case "hour":
      case undefined:
        return null;
    }
  }

  /** Build a date if the day exists in that month. */
  static realDate(year: number, month: number, day: number): PlainDate | null {
    if (
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > Dates.daysInMonth(year, month)
    ) {
      return null;
    }
    return { year, month, day };
  }

  /** The next date with this month and day on or after today, or in `year` when given. */
  static upcoming(
    month: number,
    day: number,
    year: number | null,
    today: PlainDate,
  ): PlainDate | null {
    if (year !== null) {
      return CalendarDates.realDate(year, month, day);
    }
    // February 29 is up to eight years away, across a century that is not a leap year.
    for (let ahead = 0; ahead <= 8; ahead++) {
      const date = CalendarDates.realDate(today.year + ahead, month, day);
      if (date !== null && Dates.compare(date, today) >= 0) {
        return date;
      }
    }
    return null;
  }
}
