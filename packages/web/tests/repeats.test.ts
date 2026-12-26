/** @file Tests for picking how a task repeats, and how each repeat reads. */

import { Dates, type Due, type RecurrenceRule } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  TaskLineActions,
  bulkDue,
  changeDue,
  dateTextOf,
  dueFromPhrase,
  everFalls,
  mayEndOn,
  monthlyChoices,
  repeating,
  repeatText,
  sameRepeat,
  usualRepeats,
  withFrequency,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

const TODAY = { year: 2026, month: 12, day: 18 };
const FRIDAY = "2026-12-18";

/** The rule a phrase makes. */
function typed(phrase: string): RecurrenceRule {
  const rule = dueFromPhrase(new Workspace().context(), phrase)?.recurrence;
  if (rule === null || rule === undefined) {
    throw new Error(`${phrase} does not repeat`);
  }
  return rule;
}

/** How a rule reads. */
function text(rule: RecurrenceRule): string {
  return repeatText(rule, dateTextOf(new Workspace().state));
}

/** A date without a time or a repeat. */
function on(date: string): Due {
  return { date, time: null, recurrence: null, text: date };
}

describe("repeatText", () => {
  it.each([
    ["every day", "every day"],
    ["every 3 days", "every 3 days"],
    ["every weekday", "every weekday"],
    ["every mon, wed, fri", "every week on Monday, Wednesday, and Friday"],
    ["every 2nd tuesday", "every month on the 2nd Tuesday"],
    ["every last day", "every month on the last day"],
    ["every jan 27", "every year on Jan 27"],
    ["every! 2 days", "every 2 days, counted from when it is done"],
    ["every day until jun 1 2027", "every day until Jun 1, 2027"],
  ])("reads %s in full", (phrase, expected) => {
    expect(text(typed(phrase))).toBe(expected);
  });
});

describe("usualRepeats", () => {
  it("falls on the day the task is on", () => {
    expect(usualRepeats(FRIDAY).map(text)).toStrictEqual([
      "every day",
      "every weekday",
      "every week on Friday",
      "every month on the 18th",
      "every year on Dec 18",
    ]);
  });

  it.each(["every day", "every weekday", "every friday", "every 18th"])(
    "knows what was typed: %s",
    (phrase) => {
      const rule = typed(phrase);
      const alike = usualRepeats(FRIDAY).filter((each) =>
        sameRepeat(each, rule),
      );
      expect(alike).toHaveLength(1);
    },
  );
});

describe("repeating", () => {
  it("starts today when there is no date, and keeps the time there is", () => {
    const [daily = null] = usualRepeats(FRIDAY);
    expect(repeating(null, daily, TODAY)?.date).toBe(FRIDAY);
    const timed = repeating(
      { ...on("2026-12-20"), time: "09:00" },
      daily,
      TODAY,
    );
    expect(timed).toMatchObject({ date: "2026-12-20", time: "09:00" });
  });

  it("begins on the first day the rule falls on", () => {
    const weekdays = usualRepeats("2026-12-19")[1] ?? null;
    // December 19 is a Saturday.
    expect(repeating(on("2026-12-19"), weekdays, TODAY)?.date).toBe(
      "2026-12-21",
    );
  });

  it("changes nothing when it would end before it begins", () => {
    const friday = withFrequency(null, "week", FRIDAY);
    const mondays = { ...friday, weekdays: [1], until: "2026-12-19" } as const;
    expect(everFalls(mondays, FRIDAY)).toBe(false);
    expect(repeating(on(FRIDAY), mondays, TODAY)).toStrictEqual(on(FRIDAY));
    expect(everFalls({ ...mondays, until: "2026-12-21" }, FRIDAY)).toBe(true);
  });

  it("is given to all of several tasks, or to none", () => {
    const ws = new Workspace();
    for (const line of [
      "Oil the hands jan 5 2031",
      "Dust the case jan 20 2031",
    ]) {
      ws.run(
        new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS),
      );
    }
    const tasks = [ws.task("Oil the hands"), ws.task("Dust the case")];
    const daily = withFrequency(null, "day", "2031-01-05");
    const until = (day: string): ReturnType<typeof bulkDue> =>
      bulkDue(ws.context(), tasks, {
        kind: "repeat",
        rule: { ...daily, until: day },
        today: TODAY,
      });
    expect(until("2031-01-10")).toStrictEqual({
      ok: false,
      error: "The repeat would end before the date of 1 task.",
    });
    expect(until("2031-01-20")).toMatchObject({ ok: true });
  });

  it("goes away without taking the date", () => {
    const [daily = null] = usualRepeats(FRIDAY);
    const due = repeating(on(FRIDAY), daily, TODAY);
    expect(repeating(due, null, TODAY)).toMatchObject({
      date: FRIDAY,
      recurrence: null,
    });
    expect(repeating(null, null, TODAY)).toBeNull();
  });
});

describe("a rule of one's own", () => {
  it("keeps its gap and end when its unit changes, and takes its days from the date", () => {
    const rule = { ...typed("every 2 weeks"), until: "2027-06-01" };
    expect(text(withFrequency(rule, "month", FRIDAY))).toBe(
      "every 2 months on the 18th until Jun 1, 2027",
    );
  });

  it("offers the fifth weekday of a month as the last", () => {
    const [, weekday] = monthlyChoices(Dates.parse("2026-12-30"));
    expect(weekday?.nthWeekday).toStrictEqual({ n: -1, weekday: 3 });
  });

  it("cannot end before it starts", () => {
    expect(mayEndOn(FRIDAY, FRIDAY)).toBe(true);
    expect(mayEndOn("0002-06-01", FRIDAY)).toBe(false);
  });
});

describe("changeDue with a repeat", () => {
  it("sets it on the task", () => {
    const ws = new Workspace();
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Feed the cat"),
        NO_DEFAULTS,
      ),
    );
    const [daily = null] = usualRepeats(FRIDAY);
    const change = { kind: "repeat", rule: daily, today: TODAY } as const;
    ws.run(changeDue(ws.context(), ws.task("Feed the cat"), change));
    expect(ws.task("Feed the cat").due).toMatchObject({
      date: FRIDAY,
      recurrence: { frequency: "day" },
    });
  });
});
