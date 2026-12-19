/** @file Tests for how dates are written, and how the chosen format changes what is read. */

import { describe, expect, it } from "vitest";

import { plainDate } from "@waymark/core";
import { emptyState } from "@waymark/sync";

import {
  chosenFormat,
  dateTextIn,
  dateTextOf,
  dateTone,
  regionalFormat,
  setSetting,
} from "../src/workspace/index.js";
import { Workspace } from "./workspace-fixtures.js";

const TODAY = plainDate(2026, 12, 17);
const US = dateTextIn("month-first");

describe("dates in a format", () => {
  it.each([
    [plainDate(2026, 12, 17), "Today", "today"],
    [plainDate(2026, 12, 18), "Tomorrow", "soon"],
    [plainDate(2026, 12, 16), "Yesterday", "overdue"],
    [plainDate(2026, 12, 21), "Monday", "soon"],
    [plainDate(2027, 1, 2), "Jan 2, 2027", "later"],
    [plainDate(2026, 12, 30), "Dec 30", "later"],
  ])("labels %j as %s with tone %s", (date, label, tone) => {
    expect(US.label(date, TODAY)).toBe(label);
    expect(dateTone(date, TODAY)).toBe(tone);
  });

  it.each([
    ["month-first", "Today · Thurs, Dec 17", "Sat, Jan 2, 2027", "Jan 2, 2027"],
    ["day-first", "Today · Thurs 17 Dec", "Sat 2 Jan 2027", "2 Jan 2027"],
    ["iso", "Today · Thurs 2026-12-17", "Sat 2027-01-02", "2027-01-02"],
  ] as const)("writes %s", (format, today, later, label) => {
    const dates = dateTextIn(format);
    const next = plainDate(2027, 1, 2);
    expect(dates.heading(TODAY, TODAY)).toBe(today);
    expect(dates.heading(next, TODAY)).toBe(later);
    expect(dates.label(next, TODAY)).toBe(label);
  });

  it("adds the time and a repeat marker to due labels", () => {
    const due = {
      date: "2026-12-18",
      time: "09:00",
      recurrence: null,
      text: "tomorrow 9am",
    };
    expect(US.due(due, TODAY)).toEqual({
      text: "Tomorrow 9am",
      tone: "soon",
      recurring: false,
    });
  });
});

describe("the format to use", () => {
  it.each([
    ["en-US", "month-first"],
    ["en-GB", "day-first"],
    ["de-DE", "day-first"],
    ["sv-SE", "iso"],
  ])("follows the region: %s", (language, format) => {
    expect(regionalFormat(language)).toBe(format);
  });

  it("is the account's once it has chosen", () => {
    const ws = new Workspace();
    expect(chosenFormat(emptyState())).toBeNull();
    ws.run(setSetting(ws.context(), "dateFormat", "day-first"));
    expect(dateTextOf(ws.state).heading(TODAY, TODAY)).toBe(
      "Today · Thurs 17 Dec",
    );
  });

  it("also decides how numbers are read", () => {
    const ws = new Workspace();
    expect(ws.draft("Call 3/4").due?.date).toBe("2027-03-04");
    ws.run(setSetting(ws.context(), "dateFormat", "day-first"));
    expect(ws.draft("Call 3/4").due?.date).toBe("2027-04-03");
  });
});
