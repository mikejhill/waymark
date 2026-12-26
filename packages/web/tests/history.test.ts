/** @file Tests for how the history screen groups entries and writes them as Markdown. */

import { Dates, TimeZone, type Activity } from "@waymark/core";
import { WorkspaceStates } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  dateTextIn,
  hashOf,
  historyDays,
  historyMarkdown,
  viewOf,
  type ViewRef,
} from "../src/workspace/index.ts";

/** An entry at a moment. */
function entry(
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

const TODAY = Dates.of(2026, 12, 18);
const ENTRIES = [
  entry(3, new Date("2026-12-18T14:05:00Z")),
  entry(2, new Date("2026-12-18T05:01:00Z"), { actorId: "bo", actor: "Bo" }),
  entry(1, new Date("2026-12-17T04:59:00Z"), {
    event: "commented",
    kind: "comment",
    detail: "Use *this* account",
  }),
];

const DATES = dateTextIn("month-first", new TimeZone("America/New_York"));

describe("historyDays", () => {
  it("groups by the day where the account is, newest first, and calls the reader You", () => {
    const days = historyDays(ENTRIES, "ana", TODAY, DATES);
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
    const text = historyMarkdown(
      "History",
      historyDays(ENTRIES, "ana", TODAY, DATES),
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
    expect(hashOf(ref)).toBe(hash);
    expect(viewOf(hash)).toStrictEqual(ref);
  });
});
