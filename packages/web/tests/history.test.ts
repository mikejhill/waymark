/** @file Tests for how the history screen groups entries and writes them as Markdown. */

import { plainDate, type Activity } from "@waymark/core";
import { describe, expect, it } from "vitest";

import { emptyState } from "@waymark/sync";

import {
  dateTextIn,
  hashOf,
  historyDays,
  historyMarkdown,
  viewOf,
  type ViewRef,
} from "../src/workspace/index.js";

/** An entry at a local time. */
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

const TODAY = plainDate(2026, 12, 18);
const ENTRIES = [
  entry(3, new Date(2026, 11, 18, 9, 5)),
  entry(2, new Date(2026, 11, 18, 0, 1), { actorId: "bo", actor: "Bo" }),
  entry(1, new Date(2026, 11, 16, 23, 59), {
    event: "commented",
    kind: "comment",
    detail: "Use *this* account",
  }),
];

const DATES = dateTextIn("month-first");

describe("historyDays", () => {
  it("groups by the local day, newest first, and calls the reader You", () => {
    const days = historyDays(ENTRIES, "ana", TODAY, DATES);
    expect(days.map(({ key }) => key)).toEqual(["2026-12-18", "2026-12-16"]);
    expect(days[0]?.title).toContain("Today");
    expect(days[0]?.lines.map(({ who }) => who)).toEqual(["You", "Bo"]);
  });
});

describe("historyMarkdown", () => {
  it("lists each day and keeps text from turning into formatting", () => {
    const text = historyMarkdown(
      "History",
      historyDays(ENTRIES, "ana", TODAY, DATES),
      emptyState(),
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
    expect(viewOf(hash)).toEqual(ref);
  });
});
