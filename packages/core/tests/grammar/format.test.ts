/** @file Tests that every task line round-trips through the formatter (P8). */

import { describe, expect, it } from "vitest";

import {
  TaskLineText,
  DateText,
  Recurrence,
  Dates,
  TaskLineParser,
  type Due,
  type LineFields,
  type RecurrenceRule,
  type TaskDraft,
} from "../../src/index.ts";
import { Sample } from "../context.ts";

/** Turns drafts into what the formatter writes, and into what must stay the same. */
class RoundTrip {
  /** Turn a draft into the fields the formatter writes. */
  static fieldsOf(draft: TaskDraft): LineFields {
    return {
      title: draft.title,
      priority: draft.priority ?? 4,
      projectName: draft.projectName,
      sectionName: draft.sectionName,
      labels: draft.labels,
      assigneeName: draft.assigneeName,
      due: draft.due,
      deadline: draft.deadline,
      durationMinutes: draft.durationMinutes,
      reminders: draft.reminders,
      uncompletable: draft.uncompletable,
    };
  }

  /** Compare everything except the typed phrase and the recurrence anchor, which may differ. */
  static comparable(draft: TaskDraft): Record<string, unknown> {
    return {
      ...RoundTrip.fieldsOf(draft),
      due: draft.due === null ? null : RoundTrip.#comparableDue(draft.due),
      reminders: draft.reminders.map((reminder) =>
        reminder.kind === "at"
          ? RoundTrip.#comparableDue(reminder.due)
          : reminder,
      ),
    };
  }

  /** A due date without its typed phrase and recurrence anchor. */
  static #comparableDue(due: Due): Record<string, unknown> {
    return {
      date: due.date,
      time: due.time,
      recurrence:
        due.recurrence === null ? null : { ...due.recurrence, anchor: "" },
    };
  }
}

const LINES = [
  "Buy milk tomorrow",
  "Call mom tomorrow at 5pm p1 #Work /Meetings @phone",
  "Pay rent every 1st at 9am #Home @bills",
  "Water plants every mon, fri",
  "Haircut every! 3 weeks",
  "Review every 2nd tue at 2:30pm",
  "Close books every last day",
  "Birthday every jan 27",
  "Stretch every day until dec 20",
  "Stand up every 2 hours",
  "License every 2 years",
  "Pay every 2 months on the 31st",
  "Clean every 2 weeks on mon, thu",
  "Review every 3 months on the 2nd tue",
  "Renew every 2 years on feb 29",
  "Close books every 2 months on the last day",
  "Settle every 2 months on the 1st, last day",
  "Draft report {jan 30} for 1h30m p2 @deep",
  "* Groceries #Home Improvement",
  "Call tom about the may report",
  "Read next week's notes",
  "Plan 2027-03-04 at 08:15",
  "Ask about p1 tickets",
  "Call mom tomorrow at 5pm !1h !10m p1 #Work",
  "Pack bags friday !tomorrow 9am",
  "Drink water !every mon, fri at 9am",
  "Fix the \\!30m typo",
];

describe("round trips", () => {
  it.each(LINES)("parses the formatted form of %s to the same task", (line) => {
    const context = Sample.lineContext();
    const first = TaskLineParser.parse(line, context);
    const formatted = TaskLineText.format(RoundTrip.fieldsOf(first), context);
    const second = TaskLineParser.parse(formatted, context);
    expect(RoundTrip.comparable(second)).toStrictEqual(
      RoundTrip.comparable(first),
    );
  });
});

describe("formatting", () => {
  it("writes absolute dates for one-off dues", () => {
    expect(
      DateText.due({
        date: "2026-12-18",
        time: "17:00",
        recurrence: null,
        text: "tomorrow",
      }),
    ).toBe("dec 18 2026 at 5pm");
  });

  it.each([
    [45, "for 45m"],
    [120, "for 2h"],
    [90, "for 1h30m"],
  ])("writes %i minutes as %s", (minutes, text) => {
    expect(TaskLineText.duration(minutes)).toBe(text);
  });

  it("escapes title words that would parse as tokens", () => {
    expect(TaskLineText.escapeTitle("Call tom", Sample.lineContext())).toBe(
      "Call \\tom",
    );
    expect(TaskLineText.escapeTitle("Plain title", Sample.lineContext())).toBe(
      "Plain title",
    );
  });

  it("formats without a context as plain text", () => {
    const line = TaskLineText.format({
      title: "Call tom",
      priority: 4,
      projectName: null,
      sectionName: null,
      labels: [],
      due: null,
      deadline: null,
      durationMinutes: null,
      reminders: [],
      uncompletable: false,
    });
    expect(line).toBe("Call tom");
  });
});

describe("the text of a due date", () => {
  it("keeps the typed phrase while it still means the same date", () => {
    const draft = TaskLineParser.parse(
      "Pay rent tomorrow 9am",
      Sample.lineContext(),
    );
    expect(
      TaskLineText.format(
        { ...RoundTrip.fieldsOf(draft) },
        Sample.lineContext(),
      ),
    ).toBe("Pay rent tomorrow 9am");
  });

  it("writes the absolute date once the phrase would mean another day", () => {
    const draft = TaskLineParser.parse(
      "Pay rent tomorrow",
      Sample.lineContext(),
    );
    const later = Sample.lineContext({ today: Dates.of(2026, 12, 20) });
    expect(TaskLineText.format({ ...RoundTrip.fieldsOf(draft) }, later)).toBe(
      "Pay rent dec 18 2026",
    );
  });
});

describe("assignee text", () => {
  const context = Sample.lineContext({ people: new Map([["", ["Sam Lee"]]]) });

  it("reads back as the same person, and a title keeps its plus sign", () => {
    const first = TaskLineParser.parse("Ask \\+Sam Lee +Sam Lee", context);
    expect(first.title).toBe("Ask +Sam Lee");
    const again = TaskLineParser.parse(
      TaskLineText.format(RoundTrip.fieldsOf(first), context),
      context,
    );
    expect(again.title).toBe("Ask +Sam Lee");
    expect(again.assigneeName).toBe("Sam Lee");
  });
});

describe("repeats written again after they advance", () => {
  /** Write a due and read it back, as editing a task does. */
  function reread(rule: RecurrenceRule, date: string): RecurrenceRule {
    const due: Due = { date, time: null, recurrence: rule, text: "" };
    const line = `Task ${DateText.due(due)}`;
    const again =
      TaskLineParser.parse(line, Sample.lineContext()).due?.recurrence ?? null;
    if (again === null) {
      throw new Error(`No repeat in ${line}`);
    }
    return again;
  }

  const base: RecurrenceRule = {
    basis: "schedule",
    frequency: "month",
    interval: 1,
    weekdays: [],
    monthDays: [],
    nthWeekday: null,
    month: null,
    anchor: "2027-01-31",
    until: null,
  };

  const read = (text: string): Due | null =>
    TaskLineParser.parse(text, Sample.lineContext()).due;

  it("keeps a month-end day after a shorter month", () => {
    const rule = reread(base, "2027-02-28");
    expect(new Recurrence(rule).next(Dates.parse("2027-02-28"))).toStrictEqual(
      Dates.parse("2027-03-31"),
    );
  });

  it("lets a repeat from completion follow the day it was done", () => {
    const rule = reread(
      { ...base, basis: "completion", anchor: "2027-01-31" },
      "2027-02-28",
    );
    expect(rule.monthDays).toStrictEqual([]);
  });

  it("keeps a month-end day for a longer interval", () => {
    const rule = reread({ ...base, interval: 2 }, "2027-03-31");
    expect(new Recurrence(rule).next(Dates.parse("2027-03-31"))).toStrictEqual(
      Dates.parse("2027-05-31"),
    );
  });

  it("keeps a leap day through the years without one", () => {
    const rule = reread(
      { ...base, frequency: "year", anchor: "2028-02-29" },
      "2029-02-28",
    );
    expect(new Recurrence(rule).next(Dates.parse("2031-03-01"))).toStrictEqual(
      Dates.parse("2032-02-29"),
    );
  });

  it("keeps a yearly interval", () => {
    const rule = reread(
      { ...base, frequency: "year", interval: 2, anchor: "2027-06-01" },
      "2029-06-01",
    );
    expect(rule.interval).toBe(2);
    expect(new Recurrence(rule).next(Dates.parse("2029-06-01"))).toStrictEqual(
      Dates.parse("2031-06-01"),
    );
  });

  it.each([
    ["week", { weekdays: [1] }, "2027-02-04"],
    ["week", { weekdays: [1], interval: 2 }, "2027-02-01"],
    ["day", { interval: 3 }, "2027-02-01"],
    ["month", {}, "2027-02-10"],
    ["month", { monthDays: [-1] }, "2027-02-10"],
    ["month", { nthWeekday: { n: 2, weekday: 2 } }, "2027-02-10"],
    ["year", { month: 1, monthDays: [31] }, "2027-02-10"],
    ["year", { interval: 2 }, "2028-02-10"],
    // Before the repeat starts, and after it ends.
    ["month", {}, "2027-01-20"],
    ["day", { until: "2027-02-09" }, "2027-02-10"],
  ] as const)(
    "keeps a date moved off a repeat by the %s: %o",
    (frequency, parts, date) => {
      const recurrence = { ...base, frequency, ...parts };
      const due: Due = { date, time: "09:00", recurrence, text: "" };
      const line = DateText.due(due);
      expect(line).toContain(" starting jan 31 2027 due ");
      expect(read(line)).toMatchObject({
        date: due.date,
        time: due.time,
        recurrence: due.recurrence,
      });
    },
  );

  it("keeps the date and the days of a moved repeat from completion", () => {
    const due: Due = {
      date: "2027-02-04",
      time: null,
      recurrence: {
        ...base,
        basis: "completion",
        frequency: "week",
        weekdays: [1],
      },
      text: "",
    };
    expect(read(DateText.due(due))).toMatchObject({
      date: due.date,
      time: due.time,
      recurrence: due.recurrence,
    });
  });

  it("writes each weekday once", () => {
    const due: Due = {
      date: "2027-01-04",
      time: null,
      recurrence: {
        ...base,
        anchor: "2027-01-04",
        frequency: "week",
        weekdays: [1, 1, 3, 1],
      },
      text: "",
    };
    expect(DateText.due(due)).toBe("every mon, wed starting jan 4 2027");
  });
});
