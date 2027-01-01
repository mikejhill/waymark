/** @file Tests for how the history screen groups entries and writes them as Markdown. */

import { Dates, TimeZone, type Activity } from "@waymark/core";
import { WorkspaceStates } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  DateFormats,
  Routes,
  HistoryText,
  type ViewRef,
} from "../src/workspace/index.ts";

/** Makes entries of the history. */
class Lived {
  static readonly today = Dates.of(2026, 12, 18);
  static readonly entries = [
    Lived.#entry(3, new Date("2026-12-18T14:05:00Z")),
    Lived.#entry(2, new Date("2026-12-18T05:01:00Z"), {
      actorId: "bo",
      actor: "Bo",
    }),
    Lived.#entry(1, new Date("2026-12-17T04:59:00Z"), {
      event: "commented",
      kind: "comment",
      detail: "Use *this* account",
    }),
  ];
  static readonly dates = DateFormats.textIn(
    "month-first",
    new TimeZone("America/New_York"),
  );

  /** An entry at a moment. */
  static #entry(
    seq: number,
    at: Date,
    changes: Partial<Activity> = {},
  ): Activity {
    return {
      seq,
      at: at.toISOString(),
      actorId: "ana",
      actor: "Ana",
      event: "completed",
      kind: "task",
      entityId: "t1",
      projectId: "home",
      taskId: "t1",
      title: "Pay rent",
      detail: "",
      ...changes,
    };
  }
}

describe("historyDays", () => {
  it("says on which earlier day a task was done, as the reader writes dates", () => {
    const [entry] = Lived.entries;
    const [day] = HistoryText.days(
      entry === undefined ? [] : [{ ...entry, detail: "2026-12-14" }],
      "ana",
      Lived.today,
      Lived.dates,
    );
    expect(day?.lines[0]?.after).toBe(", done on Mon, Dec 14");
    const [older] = HistoryText.days(
      entry === undefined ? [] : [{ ...entry, detail: "2025-12-15" }],
      "ana",
      Lived.today,
      Lived.dates,
    );
    expect(older?.lines[0]?.after).toContain("2025");
  });

  it("gives no time for a day whose time nobody knows", () => {
    const [entry] = Lived.entries;
    const days = HistoryText.days(
      entry === undefined ? [] : [{ ...entry, at: "2026-11-02" }],
      "ana",
      Lived.today,
      Lived.dates,
    );
    expect(days[0]?.key).toBe("2026-11-02");
    expect(days[0]?.lines[0]).toMatchObject({ time: "", after: "" });
    expect(
      HistoryText.markdown("Past", days, WorkspaceStates.empty()),
    ).toContain("- You completed");
  });

  it("groups by the day where the account is, newest first, and calls the reader You", () => {
    const days = HistoryText.days(
      Lived.entries,
      "ana",
      Lived.today,
      Lived.dates,
    );
    expect(days.map(({ key }) => key)).toStrictEqual([
      "2026-12-18",
      "2026-12-16",
    ]);
    expect(days[0]?.title).toContain("Today");
    expect(days[0]?.lines.map(({ time }) => time)).toStrictEqual([
      "9:05am",
      "12:01am",
    ]);
    expect(days[0]?.lines.map(({ who }) => who)).toStrictEqual(["You", "Bo"]);
  });
});

describe("historyMarkdown", () => {
  it("lists each day and keeps text from turning into formatting", () => {
    const text = HistoryText.markdown(
      "History",
      HistoryText.days(Lived.entries, "ana", Lived.today, Lived.dates),
      WorkspaceStates.empty(),
    );
    expect(text.startsWith("# History\n\n## Today")).toBe(true);
    expect(text).toContain("You completed **Pay rent**\n");
    expect(text).toContain(
      "You commented on **Pay rent**: Use \\*this\\* account\n",
    );
  });
});

describe("addresses", () => {
  it.each<[ViewRef, string]>([
    [{ kind: "history", of: "all", id: "" }, "#/history"],
    [{ kind: "history", of: "project", id: "p1" }, "#/history/project/p1"],
    [{ kind: "history", of: "task", id: "t1" }, "#/history/task/t1"],
  ])("round trip %o", (ref, hash) => {
    expect(Routes.hashOf(ref)).toBe(hash);
    expect(Routes.viewOf(hash)).toStrictEqual(ref);
  });
});
