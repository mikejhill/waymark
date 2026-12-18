/** @file Tests for template lines: dates count from the day a template is used. */

import { describe, expect, it } from "vitest";

import {
  parseTaskLine,
  plainDate,
  templateContext,
  templateLine,
  templateRows,
  type LineFields,
} from "../../src/index.js";

const SAVED = plainDate(2026, 12, 18);
const USED = plainDate(2027, 3, 1);

/** A task's fields, read from a line on the day the template is saved. */
function fields(line: string): LineFields {
  const draft = parseTaskLine(line, templateContext(SAVED));
  return { ...draft, priority: draft.priority ?? 4 };
}

describe("templateLine", () => {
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
    expect(templateLine(fields(line), SAVED)).toBe(expected);
  });

  it("leaves out the project, section, and person", () => {
    const task = {
      ...fields("Pack"),
      projectName: "Trip",
      sectionName: "Before",
      assigneeName: "Sam",
    };
    expect(templateLine(task, SAVED)).toBe("Pack");
  });

  it("keeps words in a title that look like a date", () => {
    const line = templateLine({ ...fields("x"), title: "Plan monday" }, SAVED);
    expect(parseTaskLine(line, templateContext(USED))).toMatchObject({
      title: "Plan monday",
      due: null,
    });
  });
});

describe("templateRows", () => {
  it("counts dates from the day the template is used", () => {
    const rows = templateRows(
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
