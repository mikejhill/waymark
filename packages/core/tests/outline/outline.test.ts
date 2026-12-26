/** @file Tests for template lines: dates count from the day a template is used. */

import { describe, expect, it } from "vitest";

import {
  TaskLineParser,
  Dates,
  Templates,
  type LineFields,
} from "../../src/index.ts";

const SAVED = Dates.of(2026, 12, 18);
const USED = Dates.of(2027, 3, 1);

/** Reads lines on the day the template is saved. */
class Saved {
  /** A task's fields, read from a line on the day the template is saved. */
  static fields(line: string): LineFields {
    const draft = TaskLineParser.parse(line, Templates.context(SAVED));
    return { ...draft, priority: draft.priority ?? 4 };
  }
}

describe("lines of a template", () => {
  it.each([
    ["Pack dec 18 2026", "Pack today"],
    ["Pack dec 19 2026 at 9am", "Pack tomorrow at 9am"],
    ["Pack jan 5 2027", "Pack in 18 days"],
    ["Pack dec 1 2026", "Pack today"],
    ["Pack {dec 28 2026}", "Pack {in 10 days}"],
    ["Pack !dec 20 2026 at 8am", "Pack !in 2 days at 8am"],
    ["Pack !30m for 45m p1 @bag", "Pack for 45m !30m p1 @bag"],
    ["Water every mon at 9am starting jan 4 2027", "Water every mon at 9am"],
    ["Water every day until dec 28 2026", "Water every day until in 10 days"],
    ["* Bring snacks", "* Bring snacks"],
  ])("writes %j as %j", (line, expected) => {
    expect(Templates.line(Saved.fields(line), SAVED)).toBe(expected);
  });

  it("leaves out the project, section, and person", () => {
    const task = {
      ...Saved.fields("Pack"),
      projectName: "Trip",
      sectionName: "Before",
      assigneeName: "Sam",
    };
    expect(Templates.line(task, SAVED)).toBe("Pack");
  });

  it("keeps words in a title that look like a date", () => {
    const line = Templates.line(
      { ...Saved.fields("x"), title: "Plan monday" },
      SAVED,
    );
    expect(TaskLineParser.parse(line, Templates.context(USED))).toMatchObject({
      title: "Plan monday",
      due: null,
    });
  });
});

describe("rows of a template", () => {
  it("counts dates from the day the template is used", () => {
    const rows = Templates.rows(
      [
        { kind: "section", name: "Before" },
        {
          kind: "task",
          depth: 1,
          line: "Pack in 18 days at 9am {in 20 days}",
          description: "Light",
        },
      ],
      USED,
    );
    expect(rows).toMatchObject([
      { kind: "section", name: "Before" },
      {
        kind: "task",
        depth: 1,
        description: "Light",
        draft: {
          title: "Pack",
          due: { date: "2027-03-19", time: "09:00" },
          deadline: "2027-03-21",
        },
      },
    ]);
  });
});
