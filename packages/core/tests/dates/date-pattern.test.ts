/** @file Tests for dates written by a pattern. */

import { describe, expect, it } from "vitest";

import { DatePattern, TaskLineParser, Dates } from "../../src/index.ts";
import { Sample } from "../context.ts";

const DAY = Dates.of(2027, 1, 5);

describe("a date pattern", () => {
  it.each([
    ["yyyy-mm-dd (ddd)", "2027-01-05 (Tues)"],
    ["YYYY-MM-DD (DDD)", "2027-01-05 (Tues)"],
    ["dddd, mmmm d, yyyy", "Tuesday, January 5, 2027"],
    ["d/m/yy", "5/1/27"],
    ["dd. mmm", "05. Jan"],
    ["d 'de' mmmm", "5 de January"],
    ["  d.m.  ", "5.1."],
  ])("%s writes %s", (text, written) => {
    expect(DatePattern.parse(text)?.write(DAY)).toBe(written);
  });

  it.each([
    ["", "incomplete"],
    ["yyyy-mm", "incomplete"],
    ["dddd mmm", "incomplete"],
    ["'d' m", "incomplete"],
    ["ddddd mmm", "malformed"],
    ["d mmm yyy", "malformed"],
    ["dd/mm 'day", "malformed"],
    ["md", "malformed"],
    ["yyyymd", "malformed"],
    ["m''d", "malformed"],
    ["m'1'd", "malformed"],
    [`d m${" .".repeat(20)}`, "malformed"],
    ["yyyy-dd-mm", "unreadable"],
    ["yy/mm/dd", "unreadable"],
    ["dd/yyyy/mm", "unreadable"],
    ["yy mmm d", "unreadable"],
  ])("%j is refused as %s", (text, problem) => {
    expect(DatePattern.problemWith(text)).toBe(problem);
    expect(DatePattern.parse(text)).toBeNull();
  });

  it.each([
    "yyyy-mm-dd",
    "yyyy-mm-dd (ddd)",
    "ddd yyyy-mm-dd",
    "yyyy/m/d",
    "yyyymmdd",
    "dd-mm-yyyy",
    "d. mmmm yyyy",
    "d/m/yy",
    "m-d-yyyy",
    "yyyy mmm d",
    "d mmm yy",
    "mmmm d, yyyy",
    "dddd, d 'de' mmmm 'de' yyyy",
  ])("%s can be typed as it is written", (text) => {
    const datePattern = DatePattern.parse(text) ?? undefined;
    for (const year of [2027, 2030]) {
      const date = Dates.of(year, 1, 5);
      const line = TaskLineParser.parse(
        `Pay ${datePattern?.write(date) ?? ""} at 5pm`,
        Sample.lineContext({ datePattern }),
      );
      expect(line.title).toBe("Pay");
      expect(line.due?.date).toBe(`${String(year)}-01-05`);
      expect(line.due?.time).toBe("17:00");
    }
  });

  it("is read with the year that is added where it has none", () => {
    const datePattern = DatePattern.parse("ddd d.m.") ?? undefined;
    const due = (line: string): string | undefined =>
      TaskLineParser.parse(line, Sample.lineContext({ datePattern })).due?.date;
    expect(due("Pay Tues 5.1.")).toBe("2027-01-05");
    expect(due("Pay Sat 5.1. 2030")).toBe("2030-01-05");
  });

  it("leaves other ways to type a date alone", () => {
    const datePattern = DatePattern.parse("m/d") ?? undefined;
    const due = (line: string): string | undefined =>
      TaskLineParser.parse(line, Sample.lineContext({ datePattern })).due?.date;
    expect(due("Pay 1/5/2030")).toBe("2030-01-05");
    expect(due("Pay Jan 5, 2030")).toBe("2030-01-05");
    expect(due("Pay tomorrow")).toBe("2026-12-18");
  });

  it.each([
    ["d mmm yyyy", true, false],
    ["mmm d", false, true],
    ["mm/dd/yy", false, true],
    ["ddd yyyy-mm-dd", false, false],
    ["yyyy d mmm", true, false],
  ])(
    "%s tells the order of its parts",
    (text, dayBeforeMonth, startsWithMonth) => {
      expect(DatePattern.parse(text)).toMatchObject({
        dayBeforeMonth,
        startsWithMonth,
      });
    },
  );
});
