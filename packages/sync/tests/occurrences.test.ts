/** @file Tests for passing over a date of a repeating task. */

import { TaskLineParser, type Due, type Task } from "@waymark/core";
import { describe, expect, it } from "vitest";

import { Occurrences, ReadingContexts } from "../src/index.ts";
import { Sample } from "./fixtures.ts";

const NOON = new Date("2026-12-17T12:00:00.000Z");
const STATE = Sample.seeded();

/** Makes repeating tasks. */
class Repeating {
  /** A task that repeats as written, now at a date. */
  static task(text: string, date: string): Task {
    const { due } = TaskLineParser.parse(
      `Water ${text}`,
      new ReadingContexts(STATE).forLine(NOON),
    );
    if (due === null) {
      throw new Error(`${text} is no date`);
    }
    return Sample.task({ due: { ...due, date } });
  }

  /** Where a task goes when its date is skipped. */
  static next(task: Task): Due | null {
    return Occurrences.skipping(task, STATE, NOON);
  }
}

describe("skipping a date", () => {
  it.each([
    ["every day", "2026-12-17", "2026-12-18"],
    ["every day", "2026-12-20", "2026-12-21"],
    ["every week", "2026-12-17", "2026-12-24"],
  ])("moves %s from %s to %s", (text, from, to) => {
    expect(Repeating.next(Repeating.task(text, from))?.date).toBe(to);
  });

  it("keeps today's date when an earlier one was missed", () => {
    const next = Repeating.next(Repeating.task("every day", "2026-12-10"));
    expect(next?.date).toBe("2026-12-17");
  });

  it("counts from today when it repeats from when it is done", () => {
    const next = Repeating.next(Repeating.task("every! 3 days", "2026-12-10"));
    expect(next?.date).toBe("2026-12-20");
  });

  it("goes on to the next hour from now", () => {
    const next = Repeating.next(
      Repeating.task("every hour at 9am", "2026-12-16"),
    );
    expect(next).toMatchObject({ date: "2026-12-17", time: "13:00" });
  });

  it("keeps the time", () => {
    const next = Repeating.next(Repeating.task("every day 9am", "2026-12-17"));
    expect(next).toMatchObject({ date: "2026-12-18", time: "09:00" });
  });

  it("has nowhere to go without a repeat, or past its end", () => {
    const ending = Repeating.task("every day", "2026-12-17");
    const rule = ending.due?.recurrence ?? null;
    expect(rule).not.toBeNull();
    expect(Repeating.next(Sample.task())).toBeNull();
    expect(
      Repeating.next({
        ...ending,
        due:
          ending.due === null || rule === null
            ? null
            : { ...ending.due, recurrence: { ...rule, until: "2026-12-17" } },
      }),
    ).toBeNull();
  });
});
