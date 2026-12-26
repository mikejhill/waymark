/** @file Tests for when reminders go off, including recurrence and clock changes. */

import { describe, expect, it } from "vitest";

import {
  TaskLineParser,
  Dates,
  ReminderTimes,
  TimeZone,
  type Task,
} from "../../src/index.ts";
import { Sample } from "../context.ts";

const NEW_YORK = new TimeZone("America/New_York");
const DAY = 86_400_000;

/** Works out when a line's reminders go off. */
class Alerts {
  /** A task whose due date and reminders come from a task line. */
  static taskFrom(line: string): Task {
    const draft = TaskLineParser.parse(line, Sample.lineContext());
    return Sample.task({ due: draft.due, reminders: draft.reminders });
  }

  /** When a task line's reminders go off in the span, as ISO text. */
  static timesOf(
    line: string,
    from: string,
    to: string,
    automatic: number | null = 30,
  ): string[] {
    return new ReminderTimes(
      { after: Alerts.#at(from), until: Alerts.#at(to) },
      NEW_YORK,
    )
      .of(Alerts.taskFrom(line), automatic)
      .map((instant) => new Date(instant).toISOString());
  }

  /** The instant of an ISO timestamp. */
  static #at(iso: string): number {
    return Date.parse(iso);
  }
}

describe("which reminders apply", () => {
  it("uses the automatic reminder when the task has none of its own", () => {
    const task = Alerts.taskFrom("Call mom tomorrow at 5pm");
    expect(ReminderTimes.remindersOf(task, 30)).toStrictEqual([
      { kind: "before", minutes: 30 },
    ]);
  });

  it("uses only the task's own reminders when it has some", () => {
    const task = Alerts.taskFrom("Call mom tomorrow at 5pm !1h");
    expect(ReminderTimes.remindersOf(task, 30)).toStrictEqual([
      { kind: "before", minutes: 60 },
    ]);
  });

  it("uses none when automatic reminders are off", () => {
    expect(
      ReminderTimes.remindersOf(Alerts.taskFrom("Call tomorrow 5pm"), null),
    ).toStrictEqual([]);
  });
});

describe("reminder times", () => {
  const from = "2026-12-17T15:00:00.000Z";
  const to = "2026-12-21T15:00:00.000Z";

  it("counts back from the due time", () => {
    expect(
      Alerts.timesOf("Call mom tomorrow at 5pm !1h !10m", from, to),
    ).toStrictEqual(["2026-12-18T21:00:00.000Z", "2026-12-18T21:50:00.000Z"]);
  });

  it("has nothing to count back from without a due time", () => {
    expect(Alerts.timesOf("Call mom tomorrow !30m", from, to)).toStrictEqual(
      [],
    );
  });

  it("goes off at its own date and time", () => {
    expect(Alerts.timesOf("Pack !tomorrow 9am", from, to)).toStrictEqual([
      "2026-12-18T14:00:00.000Z",
    ]);
  });

  it("repeats on a schedule of its own", () => {
    expect(
      Alerts.timesOf("Drink water !every day at 9am", from, to),
    ).toStrictEqual([
      "2026-12-18T14:00:00.000Z",
      "2026-12-19T14:00:00.000Z",
      "2026-12-20T14:00:00.000Z",
      "2026-12-21T14:00:00.000Z",
    ]);
  });

  it("repeats every few hours from the first time", () => {
    const line = "Stretch !every 4 hours at 1pm until dec 17";
    expect(Alerts.timesOf(line, from, to)).toStrictEqual([
      "2026-12-17T18:00:00.000Z",
      "2026-12-17T22:00:00.000Z",
      "2026-12-18T02:00:00.000Z",
    ]);
  });

  it("includes the end of the span but not its start", () => {
    const line = "Pack !tomorrow 9am";
    const instant = "2026-12-18T14:00:00.000Z";
    expect(Alerts.timesOf(line, instant, to)).toStrictEqual([]);
    expect(Alerts.timesOf(line, from, instant)).toStrictEqual([instant]);
  });

  it("lists two reminders for the same moment once", () => {
    expect(
      Alerts.timesOf("Call mom tomorrow at 5pm !1h !tomorrow 4pm", from, to),
    ).toHaveLength(1);
  });
});

describe("time zones", () => {
  it("turns local times into instants and back", () => {
    const instant = NEW_YORK.instant(Dates.of(2026, 7, 4), 9 * 60);
    expect(new Date(instant).toISOString()).toBe("2026-07-04T13:00:00.000Z");
    expect(NEW_YORK.local(instant)).toStrictEqual({
      date: Dates.of(2026, 7, 4),
      minutes: 540,
    });
  });

  it("moves a time skipped by the clock change past the gap", () => {
    const instant = NEW_YORK.instant(Dates.of(2027, 3, 14), 150);
    expect(NEW_YORK.local(instant).minutes).toBe(210);
  });

  it("uses the first of two equal times when clocks go back", () => {
    const instant = NEW_YORK.instant(Dates.of(2026, 11, 1), 90);
    expect(new Date(instant).toISOString()).toBe("2026-11-01T05:30:00.000Z");
  });

  it("keeps the local time of day across a clock change", () => {
    const before = NEW_YORK.instant(Dates.of(2027, 3, 13), 540);
    const after = NEW_YORK.instant(Dates.of(2027, 3, 14), 540);
    expect(after - before).toBe(DAY - 3_600_000);
  });

  it("handles zones east of UTC and half-hour offsets", () => {
    const instant = new TimeZone("Asia/Kolkata").instant(
      Dates.of(2026, 12, 18),
      0,
    );
    expect(new Date(instant).toISOString()).toBe("2026-12-17T18:30:00.000Z");
  });

  it("rejects a zone that does not exist", () => {
    expect(() => new TimeZone("Nowhere/Special")).toThrow(RangeError);
  });
});
