/** @file Tests for `!` reminders in the task line. */

import { describe, expect, it } from "vitest";

import { TaskLineText, TaskLineParser } from "../../src/index.ts";
import { Sample } from "../context.ts";

/** Reads lines with the shared context. */
class Lines {
  /** Parse a line with the shared context. */
  static parse(line: string): ReturnType<typeof TaskLineParser.parse> {
    return TaskLineParser.parse(line, Sample.lineContext());
  }
}

describe("reminders in the task line", () => {
  it.each([
    ["Call mom 5pm !30m", 30],
    ["Call mom 5pm !1h30m", 90],
    ["Call mom 5pm !10 minutes", 10],
    ["Call mom 5pm !0m", 0],
  ])("reads the offset in %s", (line, minutes) => {
    const draft = Lines.parse(line);
    expect(draft.title).toBe("Call mom");
    expect(draft.reminders).toStrictEqual([{ kind: "before", minutes }]);
  });

  it("reads a date and time without taking it for the due date", () => {
    const draft = Lines.parse("Pack bags friday !tomorrow 9am");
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
    const [reminder] = Lines.parse("Drink water !every day at 9am").reminders;
    expect(reminder).toMatchObject({
      kind: "at",
      due: { time: "09:00", recurrence: { frequency: "day" } },
    });
  });

  it("reads several reminders", () => {
    expect(Lines.parse("Call mom 5pm !1h !10m").reminders).toHaveLength(2);
  });

  it.each([
    "Great job!",
    "Fix the !important rule",
    "Wow !! really",
    "Wait \\!30m",
    "Pack !tomorrow",
  ])("finds no reminder in %s", (line) => {
    expect(Lines.parse(line).reminders).toStrictEqual([]);
  });

  it("writes reminders back in their short form", () => {
    expect(TaskLineText.reminder({ kind: "before", minutes: 90 })).toBe(
      "!1h30m",
    );
    expect(TaskLineText.reminder({ kind: "before", minutes: 0 })).toBe("!0m");
  });
});
