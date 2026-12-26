/** @file Tests for `!` reminders in the task line. */

import { describe, expect, it } from "vitest";

import { formatReminder, parseTaskLine } from "../../src/index.ts";
import { lineContext } from "../context.ts";

/** Parse a line with the shared context. */
const parse = (line: string): ReturnType<typeof parseTaskLine> =>
  parseTaskLine(line, lineContext());

describe("reminders in the task line", () => {
  it.each([
    ["Call mom 5pm !30m", 30],
    ["Call mom 5pm !1h30m", 90],
    ["Call mom 5pm !10 minutes", 10],
    ["Call mom 5pm !0m", 0],
  ])("reads the offset in %s", (line, minutes) => {
    const draft = parse(line);
    expect(draft.title).toBe("Call mom");
    expect(draft.reminders).toStrictEqual([{ kind: "before", minutes }]);
  });

  it("reads a date and time without taking it for the due date", () => {
    const draft = parse("Pack bags friday !tomorrow 9am");
    expect(draft.due?.date).toBe("2026-12-18");
    expect(draft.due?.time).toBeNull();
    expect(draft.reminders).toStrictEqual([
      {
        kind: "at",
        due: {
          date: "2026-12-18",
          time: "09:00",
          recurrence: null,
          text: "tomorrow 9am",
        },
      },
    ]);
  });

  it("reads a repeating reminder", () => {
    const [reminder] = parse("Drink water !every day at 9am").reminders;
    expect(reminder).toMatchObject({
      kind: "at",
      due: { time: "09:00", recurrence: { frequency: "day" } },
    });
  });

  it("reads several reminders", () => {
    expect(parse("Call mom 5pm !1h !10m").reminders).toHaveLength(2);
  });

  it.each([
    "Great job!",
    "Fix the !important rule",
    "Wow !! really",
    "Wait \\!30m",
    "Pack !tomorrow",
  ])("finds no reminder in %s", (line) => {
    expect(parse(line).reminders).toStrictEqual([]);
  });

  it("writes reminders back in their short form", () => {
    expect(formatReminder({ kind: "before", minutes: 90 })).toBe("!1h30m");
    expect(formatReminder({ kind: "before", minutes: 0 })).toBe("!0m");
  });
});
