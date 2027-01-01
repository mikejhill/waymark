/** @file Tests for the task line parser: one line in, one task draft out (P1). */

import { describe, expect, it } from "vitest";

import { TaskLineParser, type TaskDraft } from "../../src/index.ts";
import { Sample } from "../context.ts";

/** Reads lines with the shared context. */
class Lines {
  /** Parse with the shared fixed context. */
  static parse(
    line: string,
    overrides: Parameters<typeof Sample.lineContext>[0] = {},
  ): TaskDraft {
    return TaskLineParser.parse(line, Sample.lineContext(overrides));
  }
}

describe("dates and times", () => {
  it.each([
    ["Buy milk tomorrow", "2026-12-18"],
    ["Buy milk tom", "2026-12-18"],
    ["Buy milk today", "2026-12-17"],
    ["Buy milk friday", "2026-12-18"],
    ["Buy milk thursday", "2026-12-17"],
    ["Buy milk on monday", "2026-12-21"],
    ["Buy milk next week", "2026-12-21"],
    ["Buy milk next friday", "2026-12-25"],
    ["Buy milk next month", "2027-01-01"],
    ["Buy milk next year", "2027-01-01"],
    ["Buy milk this weekend", "2026-12-19"],
    ["Buy milk next weekend", "2026-12-26"],
    ["Buy milk in 3 days", "2026-12-20"],
    ["Buy milk in 1000 days", "2029-09-12"],
    ["Buy milk in a week", "2026-12-24"],
    ["Buy milk in 2 months", "2027-02-17"],
    ["Buy milk 2 weeks from now", "2026-12-31"],
    ["Buy milk end of month", "2026-12-31"],
    ["Buy milk eom", "2026-12-31"],
    ["Buy milk mid january", "2027-01-15"],
    ["Buy milk jan 27", "2027-01-27"],
    ["Buy milk january 27th 2028", "2028-01-27"],
    ["Buy milk 27 jan", "2027-01-27"],
    ["Buy milk dec 1", "2027-12-01"],
    ["Buy milk 2027-03-04", "2027-03-04"],
    ["Buy milk 12/25", "2026-12-25"],
    ["Buy milk 12/25/27", "2027-12-25"],
    ["Buy milk the 5th", "2027-01-05"],
    ["Buy milk the 20th", "2026-12-20"],
    ["Buy milk the first", "2027-01-01"],
  ])("reads %s as due %s", (line, date) => {
    const draft = Lines.parse(line);
    expect(draft.title).toBe("Buy milk");
    expect(draft.due?.date).toBe(date);
    expect(draft.due?.time).toBeNull();
  });

  it("reads a spelled-out day before a time", () => {
    expect(Lines.parse("Pay rent the first at 9am").due).toMatchObject({
      date: "2027-01-01",
      time: "09:00",
    });
  });

  it.each(["Fix the gate before the first snow", "Send the second draft"])(
    "keeps the words in %s",
    (line) => {
      const draft = Lines.parse(line);
      expect(draft.title).toBe(line);
      expect(draft.due).toBeNull();
    },
  );

  it("reads numeric dates in day-month order when configured", () => {
    expect(Lines.parse("Pay 25/12", { dateOrder: "dmy" }).due?.date).toBe(
      "2026-12-25",
    );
  });

  it.each([
    ["Call mom at 5pm", "2026-12-17", "17:00"],
    ["Call mom 5 pm", "2026-12-17", "17:00"],
    ["Call mom at 17:30", "2026-12-17", "17:30"],
    ["Call mom at 9", "2026-12-17", "09:00"],
    ["Call mom tomorrow at noon", "2026-12-18", "12:00"],
    ["Call mom 9:30am friday", "2026-12-18", "09:30"],
    ["Call mom at midnight", "2026-12-17", "00:00"],
  ])("reads %s as %s at %s", (line, date, time) => {
    const draft = Lines.parse(line);
    expect(draft.title).toBe("Call mom");
    expect(draft.due).toMatchObject({ date, time, recurrence: null });
  });

  it("keeps the typed phrase for display", () => {
    expect(Lines.parse("Call mom tomorrow at 5pm").due?.text).toBe(
      "tomorrow at 5pm",
    );
  });

  it("reads a time range as a start time and a duration", () => {
    const draft = Lines.parse("Workshop tomorrow 2pm-4pm");
    expect(draft.due?.time).toBe("14:00");
    expect(draft.durationMinutes).toBe(120);
  });

  it.each(["Meet at home", "Read chapter 5", "Order 12 apples", "Twelve pm"])(
    "leaves %s without a date",
    (line) => {
      const draft = Lines.parse(line);
      expect(draft.due).toBeNull();
      expect(draft.title).toBe(line);
    },
  );

  it("rejects dates that do not exist", () => {
    expect(Lines.parse("Pay feb 30").due).toBeNull();
  });
});

describe("dates far ahead", () => {
  it("reads feb 29 as the next leap year's", () => {
    expect(Lines.parse("Pay feb 29").due?.date).toBe("2028-02-29");
  });

  it("reads feb 29 across a century without one", () => {
    expect(
      Lines.parse("Pay feb 29", { today: { year: 2097, month: 3, day: 1 } }).due
        ?.date,
    ).toBe("2104-02-29");
  });

  it("starts next week on the calendar's first day", () => {
    expect(Lines.parse("Plan next week", { weekStart: 0 }).due?.date).toBe(
      "2026-12-20",
    );
  });
});

describe("recurrence", () => {
  it("reads a monthly rule with a time", () => {
    const draft = Lines.parse("Pay rent every 1st at 9am #Home");
    expect(draft.title).toBe("Pay rent");
    expect(draft.projectName).toBe("Home");
    expect(draft.due).toMatchObject({
      date: "2027-01-01",
      time: "09:00",
      text: "every 1st at 9am",
    });
    expect(draft.due?.recurrence).toMatchObject({
      basis: "schedule",
      frequency: "month",
      monthDays: [1],
    });
  });

  it.each([
    ["every day", "2026-12-17", "day", 1],
    ["daily", "2026-12-17", "day", 1],
    ["every weekday", "2026-12-17", "week", 1],
    ["every mon, fri", "2026-12-18", "week", 1],
    ["every monday and wednesday", "2026-12-21", "week", 1],
    ["every other week", "2026-12-17", "week", 2],
    ["every 3 days", "2026-12-17", "day", 3],
    ["every 2nd tuesday", "2027-01-12", "month", 1],
    ["every last friday", "2026-12-25", "month", 1],
    ["every last day", "2026-12-31", "month", 1],
    ["every 1st, 15th", "2027-01-01", "month", 1],
    ["every jan 27", "2027-01-27", "year", 1],
    ["every 27th january", "2027-01-27", "year", 1],
    ["every year", "2026-12-17", "year", 1],
    ["every 3 months starting jan", "2027-01-01", "month", 3],
    ["every mon due jan 7 2027", "2027-01-07", "week", 1],
    ["every week starting jan 4", "2027-01-04", "week", 1],
    ["every weekend", "2026-12-19", "week", 1],
    ["every 2 weeks on mon, thu", "2026-12-17", "week", 2],
    ["every 2 months on the 31st", "2026-12-31", "month", 2],
    ["every 3 months on the 2nd tue", "2027-03-09", "month", 3],
    ["every 2 years on feb 29", "2028-02-29", "year", 2],
  ])("reads %s with first date %s", (phrase, date, frequency, interval) => {
    const draft = Lines.parse(`Water plants ${phrase}`);
    expect(draft.title).toBe("Water plants");
    expect(draft.due?.date).toBe(date);
    expect(draft.due?.recurrence).toMatchObject({ frequency, interval });
  });

  it("reads every! as repeating from completion", () => {
    expect(Lines.parse("Haircut every! 3 weeks").due?.recurrence?.basis).toBe(
      "completion",
    );
  });

  it("reads until bounds", () => {
    const draft = Lines.parse("Stretch every day until dec 20");
    expect(draft.due?.recurrence?.until).toBe("2026-12-20");
  });

  it.each(["starting", "until", "due"])(
    "leaves a day that its month does not have after %s",
    (word) => {
      const draft = Lines.parse(`Pay every mon ${word} feb 30 2027`);
      expect(draft.title).toBe(`Pay ${word} feb 30 2027`);
      expect(draft.due).toMatchObject(Lines.parse("Pay every mon").due ?? {});
    },
  );

  it("drops a rule whose bounds leave no occurrence", () => {
    const draft = Lines.parse("Stretch every day starting jan 5 until jan 1");
    expect(draft.due?.recurrence).toBeNull();
  });

  it("gives day parts a time", () => {
    expect(Lines.parse("Journal every evening").due?.time).toBe("19:00");
    expect(Lines.parse("Journal every morning at 7am").due?.time).toBe("07:00");
  });

  it("starts hourly rules at the next whole hour", () => {
    const draft = Lines.parse("Stand up every 2 hours");
    expect(draft.due).toMatchObject({ date: "2026-12-17", time: "11:00" });
    expect(draft.due?.recurrence?.frequency).toBe("hour");
  });

  it("starts an hourly rule tomorrow when the next whole hour is midnight", () => {
    const draft = Lines.parse("Stretch every hour", {
      nowMinutes: 23 * 60 + 40,
    });
    expect(draft.due).toMatchObject({ date: "2026-12-18", time: "00:00" });
  });

  it("drops an hourly rule whose first hour is past its end", () => {
    const draft = Lines.parse("Stretch every hour until dec 17", {
      nowMinutes: 23 * 60 + 40,
    });
    expect(draft.due?.recurrence ?? null).toBeNull();
  });

  it("reads numbered days and the last day together", () => {
    expect(
      Lines.parse("Pay every 2 months on the 1st and last day").due?.recurrence
        ?.monthDays,
    ).toStrictEqual([1, -1]);
  });

  it("reads each weekday once", () => {
    expect(
      Lines.parse("Run every mon, mon, wed").due?.recurrence?.weekdays,
    ).toStrictEqual([1, 3]);
  });

  it("leaves an interval's on as text when no days follow", () => {
    const draft = Lines.parse("Call every 2 weeks on time");
    expect(draft.title).toBe("Call on time");
    expect(draft.due?.recurrence?.interval).toBe(2);
  });

  it.each(["Read every page", "every", "every 0 days"])(
    "leaves %s as text",
    (line) => {
      expect(Lines.parse(line).due).toBeNull();
    },
  );
});

describe("other tokens", () => {
  it("reads priority, labels, deadline, and duration", () => {
    const draft = Lines.parse("Draft report p2 @deep @work {jan 30} for 1h30m");
    expect(draft).toMatchObject({
      title: "Draft report",
      priority: 2,
      labels: ["deep", "work"],
      deadline: "2027-01-30",
      durationMinutes: 90,
    });
  });

  it.each([
    ["for 45 min", 45],
    ["for 2h", 120],
    ["for 1.5 hours", 90],
    ["for 30m", 30],
  ])("reads %s as %i minutes", (phrase, minutes) => {
    expect(Lines.parse(`Run ${phrase}`).durationMinutes).toBe(minutes);
  });

  it("keeps 'for' text that is not a duration", () => {
    expect(Lines.parse("Shop for gifts").title).toBe("Shop for gifts");
  });

  it("matches multi-word project names, longest first", () => {
    const draft = Lines.parse("Fix sink #Home Improvement");
    expect(draft.projectName).toBe("Home Improvement");
    expect(draft.title).toBe("Fix sink");
  });

  it("leaves unknown projects as text", () => {
    const draft = Lines.parse("Clean #Garage");
    expect(draft.projectName).toBeNull();
    expect(draft.title).toBe("Clean #Garage");
  });

  it("matches sections in the chosen project", () => {
    const draft = Lines.parse("Buy stamps /Errands #Home");
    expect(draft).toMatchObject({
      projectName: "Home",
      sectionName: "Errands",
      title: "Buy stamps",
    });
    expect(Lines.parse("Buy stamps /Errands").sectionName).toBeNull();
  });

  it("reads the uncompletable prefix", () => {
    expect(Lines.parse("* Groceries")).toMatchObject({
      uncompletable: true,
      title: "Groceries",
    });
  });

  it("ignores an unclosed or invalid deadline", () => {
    expect(Lines.parse("Plan {jan 30").deadline).toBeNull();
    expect(Lines.parse("Plan {soon}").deadline).toBeNull();
  });

  it("returns tokens in line order with their offsets", () => {
    const line = "Pay p1 tomorrow @bills";
    const kinds = Lines.parse(line).tokens.map((token) => [
      token.kind,
      line.slice(token.start, token.end),
    ]);
    expect(kinds).toStrictEqual([
      ["priority", "p1"],
      ["due", "tomorrow"],
      ["label", "@bills"],
    ]);
  });
});

describe("reverting and escaping", () => {
  it("keeps a reverted token as text", () => {
    const line = "Call tom about it";
    const draft = Lines.parse(line, { disabled: [line.indexOf("tom")] });
    expect(draft.due).toBeNull();
    expect(draft.title).toBe(line);
  });

  it("ends a phrase or a name before a word that is kept as text", () => {
    const line = "Call Sam tomorrow 9am #Home Garden";
    const draft = Lines.parse(line, {
      disabled: [line.indexOf("9am"), line.indexOf("Garden")],
      projects: ["Home", "Home Garden"],
    });
    expect(draft).toMatchObject({
      title: "Call Sam 9am Garden",
      projectName: "Home",
      due: { time: null, text: "tomorrow" },
    });
  });

  it("ends a name that was filled in before what is typed after it", () => {
    const line = "#Home Improvement estimates";
    const projects = ["Home", "Home Improvement"];
    expect(Lines.parse(line, { projects, written: [0] })).toMatchObject({
      projectName: "Home",
      title: "Improvement estimates",
    });
    expect(Lines.parse(line, { projects, written: [0, 6] })).toMatchObject({
      projectName: "Home Improvement",
      title: "estimates",
    });
  });

  it("treats backslash-prefixed words as text and drops the backslash", () => {
    const draft = Lines.parse("Call \\tom about \\p1");
    expect(draft.due).toBeNull();
    expect(draft.priority).toBeNull();
    expect(draft.title).toBe("Call tom about p1");
  });

  it.each([
    [String.raw`Path \ !`, String.raw`Path \!`],
    [String.raw`\ ? next`, String.raw`\? next`],
    [String.raw`Wait \! then`, "Wait ! then"],
    [
      String.raw`Run  ` + "`grep \\d+  a .`" + String.raw` \now`,
      "Run `grep \\d+  a .` now",
    ],
    [String.raw`Wait , then \tom .`, "Wait, then tom."],
  ])("keeps a backslash that stands alone: %s", (line, title) => {
    expect(Lines.parse(line).title).toBe(title);
  });
});

describe("assignees", () => {
  const people = new Map([["home", ["Sam", "Sam Lee", "me"]]]);

  it("are the longest known name in the task's project", () => {
    const draft = Lines.parse("Paint +Sam Lee #Home", { people });
    expect(draft).toMatchObject({ title: "Paint", assigneeName: "Sam Lee" });
    expect(Lines.parse("Paint +me #Home", { people }).assigneeName).toBe("me");
  });

  it("stay text for anyone who does not have the project", () => {
    for (const line of ["Paint +Sam", "Paint +Kit #Home", "Paint +5 #Home"]) {
      const draft = Lines.parse(line, { people });
      expect(draft.assigneeName).toBeNull();
      expect(draft.title).toContain("+");
    }
  });
});
