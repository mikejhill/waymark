/** @file Tests for how dates are written, and how the chosen format changes what is read. */

import { DatePattern, Dates } from "@waymark/core";
import { AccountSettings, WorkspaceStates } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  DateFormats,
  DayNames,
  SettingActions,
} from "../src/workspace/index.ts";
import { Workspace } from "./workspace-fixtures.ts";

/** Days and the formats that they are written in. */
class Written {
  static readonly today = Dates.of(2026, 12, 17);
  static readonly us = DateFormats.textIn("month-first");

  /** A pattern that is known to be good. */
  static pattern(text: string): DatePattern {
    const read = DatePattern.parse(text);
    if (read === null) {
      throw new Error(`Not a pattern: ${text}`);
    }
    return read;
  }
}

describe("dates in a format", () => {
  it.each([
    [Dates.of(2026, 12, 17), "Today", "today"],
    [Dates.of(2026, 12, 18), "Tomorrow", "soon"],
    [Dates.of(2026, 12, 16), "Yesterday", "overdue"],
    [Dates.of(2026, 12, 21), "Monday", "soon"],
    [Dates.of(2027, 1, 2), "Jan 2, 2027", "later"],
    [Dates.of(2026, 12, 30), "Dec 30", "later"],
  ])("labels %j as %s with tone %s", (date, label, tone) => {
    expect(Written.us.label(date, Written.today)).toBe(label);
    expect(DayNames.toneOf(date, Written.today)).toBe(tone);
  });

  it.each([
    ["month-first", "Today · Thurs, Dec 17", "Sat, Jan 2, 2027", "Jan 2, 2027"],
    ["day-first", "Today · Thurs 17 Dec", "Sat 2 Jan 2027", "2 Jan 2027"],
    ["iso", "Today · Thurs 2026-12-17", "Sat 2027-01-02", "2027-01-02"],
  ] as const)("writes %s", (format, today, later, label) => {
    const dates = DateFormats.textIn(format);
    const next = Dates.of(2027, 1, 2);
    expect(dates.heading(Written.today, Written.today)).toBe(today);
    expect(dates.heading(next, Written.today)).toBe(later);
    expect(dates.label(next, Written.today)).toBe(label);
  });

  it("writes a format of one's own everywhere as it was spelled out", () => {
    const dates = DateFormats.textIn(Written.pattern("yyyy-mm-dd (ddd)"));
    const next = Dates.of(2027, 1, 2);
    expect(dates.heading(Written.today, Written.today)).toBe(
      "Today · 2026-12-17 (Thurs)",
    );
    expect(dates.label(next, Written.today)).toBe("2027-01-02 (Sat)");
    expect(dates.weekStart).toBe(1);
  });

  it("adds the year a format leaves out, for a day of another year", () => {
    const dates = DateFormats.textIn(Written.pattern("ddd d.m."));
    const next = Dates.of(2027, 1, 2);
    expect(dates.weekday(Written.today, 2026)).toBe("Thurs 17.12.");
    expect(dates.label(next, Written.today)).toBe("Sat 2.1. 2027");
    expect(dates.heading(next, Written.today)).toBe("Sat 2.1. 2027");
  });

  it("adds the time and a repeat marker to due labels", () => {
    const due = {
      date: "2026-12-18",
      time: "09:00",
      recurrence: null,
      text: "tomorrow 9am",
    };
    expect(Written.us.due(due, Written.today)).toStrictEqual({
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
    expect(DateFormats.regionalFormat(language)).toBe(format);
  });

  it("is the account's once it has chosen", () => {
    const ws = new Workspace();
    expect(
      new AccountSettings(WorkspaceStates.empty()).dateFormat(),
    ).toBeNull();
    ws.run(new SettingActions(ws.context()).set("dateFormat", "day-first"));
    expect(
      DateFormats.textOf(ws.state).heading(Written.today, Written.today),
    ).toBe("Today · Thurs 17 Dec");
  });

  it.each([
    ["dd.mm.yyyy", "day-first"],
    ["mm/dd/yyyy", "month-first"],
    ["yyyy-mm-dd (ddd)", "iso"],
  ])(
    "keeps the nearest named one for devices without patterns: %s",
    (text, near) => {
      const ws = new Workspace();
      ws.run(
        new SettingActions(ws.context()).setDateFormat(Written.pattern(text)),
      );
      expect(ws.state.setting.get("dateFormat")?.value).toBe(near);
      expect(new AccountSettings(ws.state).dateFormat()).toMatchObject({
        text,
      });
      ws.run(new SettingActions(ws.context()).setDateFormat("day-first"));
      expect(new AccountSettings(ws.state).dateFormat()).toBe("day-first");
    },
  );

  it("also decides how numbers are read", () => {
    const ws = new Workspace();
    expect(ws.draft("Call 3/4").due?.date).toBe("2027-03-04");
    ws.run(new SettingActions(ws.context()).set("dateFormat", "day-first"));
    expect(ws.draft("Call 3/4").due?.date).toBe("2027-04-03");
    ws.run(
      new SettingActions(ws.context()).setDateFormat(
        Written.pattern("yyyy-mm-dd (ddd)"),
      ),
    );
    expect(ws.draft("Call 3/4").due?.date).toBe("2027-03-04");
    ws.run(
      new SettingActions(ws.context()).setDateFormat(
        Written.pattern("dd.mm.yyyy"),
      ),
    );
    expect(ws.draft("Call 3/4").due?.date).toBe("2027-04-03");
  });
});
