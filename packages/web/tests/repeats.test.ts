/** @file Tests for picking how a task repeats, and how each repeat reads. */

import { Dates, type Due, type RecurrenceRule } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  TaskLineActions,
  BulkActions,
  FieldActions,
  DateFormats,
  RepeatRules,
  RepeatText,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Reads and writes how often something repeats. */
class Repeats {
  static readonly today = { year: 2026, month: 12, day: 18 };
  static readonly friday = "2026-12-18";

  /** The rule a phrase makes. */
  static typed(phrase: string): RecurrenceRule {
    const rule = new FieldActions(new Workspace().context()).dueFromPhrase(
      phrase,
    )?.recurrence;
    if (rule === null || rule === undefined) {
      throw new Error(`${phrase} does not repeat`);
    }
    return rule;
  }

  /** How a rule reads. */
  static text(rule: RecurrenceRule): string {
    return RepeatText.of(rule, DateFormats.textOf(new Workspace().state));
  }

  /** A date without a time or a repeat. */
  static on(date: string): Due {
    return { date, time: null, recurrence: null, text: date };
  }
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
    ["every! 2 days", "every 2 days, counted from the day it is completed"],
    ["every day until jun 1 2027", "every day until Jun 1, 2027"],
  ])("reads %s in full", (phrase, expected) => {
    expect(Repeats.text(Repeats.typed(phrase))).toBe(expected);
  });
});

describe("usualRepeats", () => {
  it("falls on the day the task is on", () => {
    expect(
      RepeatRules.usual(Repeats.friday).map((rule) => Repeats.text(rule)),
    ).toStrictEqual([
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
      const rule = Repeats.typed(phrase);
      const alike = RepeatRules.usual(Repeats.friday).filter((each) =>
        RepeatRules.areSame(each, rule),
      );
      expect(alike).toHaveLength(1);
    },
  );
});

describe("repeating", () => {
  it("starts today when there is no date, and keeps the time there is", () => {
    const [daily = null] = RepeatRules.usual(Repeats.friday);
    expect(RepeatRules.repeating(null, daily, Repeats.today)?.date).toBe(
      Repeats.friday,
    );
    const timed = RepeatRules.repeating(
      { ...Repeats.on("2026-12-20"), time: "09:00" },
      daily,
      Repeats.today,
    );
    expect(timed).toMatchObject({ date: "2026-12-20", time: "09:00" });
  });

  it("begins on the first day the rule falls on", () => {
    const weekdays = RepeatRules.usual("2026-12-19")[1] ?? null;
    // December 19 is a Saturday.
    expect(
      RepeatRules.repeating(Repeats.on("2026-12-19"), weekdays, Repeats.today)
        ?.date,
    ).toBe("2026-12-21");
  });

  it("changes nothing when it would end before it begins", () => {
    const friday = RepeatRules.withFrequency(null, "week", Repeats.friday);
    const mondays = { ...friday, weekdays: [1], until: "2026-12-19" } as const;
    expect(RepeatRules.everFalls(mondays, Repeats.friday)).toBe(false);
    expect(
      RepeatRules.repeating(Repeats.on(Repeats.friday), mondays, Repeats.today),
    ).toStrictEqual(Repeats.on(Repeats.friday));
    expect(
      RepeatRules.everFalls(
        { ...mondays, until: "2026-12-21" },
        Repeats.friday,
      ),
    ).toBe(true);
  });

  it("is given to all of several tasks, or to none", () => {
    const ws = new Workspace();
    for (const line of [
      "Oil the hands jan 5 2031",
      "Dust the case jan 20 2031",
    ]) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    const tasks = [ws.task("Oil the hands"), ws.task("Dust the case")];
    const daily = RepeatRules.withFrequency(null, "day", "2031-01-05");
    const until = (day: string): ReturnType<BulkActions["setDue"]> =>
      new BulkActions(ws.context()).setDue(tasks, {
        kind: "repeat",
        rule: { ...daily, until: day },
        today: Repeats.today,
      });
    expect(until("2031-01-10")).toStrictEqual({
      ok: false,
      error: "The repeat would end before the date of 1 task.",
    });
    expect(until("2031-01-20")).toMatchObject({ ok: true });
  });

  it("goes away without taking the date", () => {
    const [daily = null] = RepeatRules.usual(Repeats.friday);
    const due = RepeatRules.repeating(
      Repeats.on(Repeats.friday),
      daily,
      Repeats.today,
    );
    expect(RepeatRules.repeating(due, null, Repeats.today)).toMatchObject({
      date: Repeats.friday,
      recurrence: null,
    });
    expect(RepeatRules.repeating(null, null, Repeats.today)).toBeNull();
  });
});

describe("a rule of one's own", () => {
  it("keeps its gap and end when its unit changes, and takes its days from the date", () => {
    const rule = { ...Repeats.typed("every 2 weeks"), until: "2027-06-01" };
    expect(
      Repeats.text(RepeatRules.withFrequency(rule, "month", Repeats.friday)),
    ).toBe("every 2 months on the 18th until Jun 1, 2027");
  });

  it("offers the fifth weekday of a month as the last", () => {
    const [, weekday] = RepeatRules.monthlyChoices(Dates.parse("2026-12-30"));
    expect(weekday?.nthWeekday).toStrictEqual({ n: -1, weekday: 3 });
  });

  it("cannot end before it starts", () => {
    expect(RepeatRules.mayEndOn(Repeats.friday, Repeats.friday)).toBe(true);
    expect(RepeatRules.mayEndOn("0002-06-01", Repeats.friday)).toBe(false);
  });
});

describe("changeDue with a repeat", () => {
  it("sets it on the task", () => {
    const ws = new Workspace();
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Feed the cat"),
        Workspaces.noDefaults,
      ),
    );
    const [daily = null] = RepeatRules.usual(Repeats.friday);
    const change = {
      kind: "repeat",
      rule: daily,
      today: Repeats.today,
    } as const;
    ws.run(
      new FieldActions(ws.context()).changeDue(ws.task("Feed the cat"), change),
    );
    expect(ws.task("Feed the cat").due).toMatchObject({
      date: Repeats.friday,
      recurrence: { frequency: "day" },
    });
  });
});
