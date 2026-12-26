/** @file Tests for calendar date arithmetic. */

import { describe, expect, it } from "vitest";

import {
  addDays,
  addMonths,
  daysInMonth,
  endOfMonth,
  formatIsoDate,
  formatTime,
  formatTimeShort,
  parseIsoDate,
  parseTime,
  plainDate,
  sameDate,
  startOfWeek,
  weekday,
  ValidationError,
} from "../../src/index.ts";

describe("plain dates", () => {
  it("normalizes overflowing days into the next month", () => {
    expect(plainDate(2027, 1, 32)).toStrictEqual({
      year: 2027,
      month: 2,
      day: 1,
    });
  });

  it("round-trips ISO text", () => {
    expect(formatIsoDate(parseIsoDate("2028-02-29"))).toBe("2028-02-29");
  });

  it.each(["2027-02-29", "2027-13-01", "27-01-01", "tomorrow"])(
    "rejects %s as an ISO date",
    (text) => {
      expect(() => parseIsoDate(text)).toThrow(ValidationError);
    },
  );

  it("clamps month arithmetic to the end of shorter months", () => {
    expect(addMonths({ year: 2027, month: 1, day: 31 }, 1)).toStrictEqual({
      year: 2027,
      month: 2,
      day: 28,
    });
    expect(addMonths({ year: 2027, month: 1, day: 15 }, -2)).toStrictEqual({
      year: 2026,
      month: 11,
      day: 15,
    });
  });

  it("knows weekdays, week starts, and month ends", () => {
    const today = { year: 2026, month: 12, day: 17 };
    expect(weekday(today)).toBe(4);
    expect(startOfWeek(today, 1)).toStrictEqual({
      year: 2026,
      month: 12,
      day: 14,
    });
    expect(endOfMonth(today).day).toBe(31);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(sameDate(addDays(today, 15), { year: 2027, month: 1, day: 1 })).toBe(
      true,
    );
  });
});

describe("times of day", () => {
  it("round-trips HH:MM", () => {
    expect(formatTime(parseTime("07:05"))).toBe("07:05");
  });

  it("rejects invalid times", () => {
    expect(() => parseTime("24:00")).toThrow(ValidationError);
  });

  it.each([
    [0, "12am"],
    [9 * 60, "9am"],
    [12 * 60, "noon"],
    [13 * 60 + 30, "1:30pm"],
  ])("writes %i minutes as %s", (minutes, text) => {
    expect(formatTimeShort(minutes)).toBe(text);
  });
});
