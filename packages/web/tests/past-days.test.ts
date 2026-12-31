/** @file Tests for reading a day that has been. */

import { Dates } from "@waymark/core";
import { describe, expect, it } from "vitest";

import { PastDays } from "../src/workspace/index.ts";
import { Workspace } from "./workspace-fixtures.ts";

/** Reads phrases on Thursday, 17 December 2026. */
class Phrases {
  /** The day a phrase names, as an ISO date. */
  static read(phrase: string): string | null {
    const day = new PastDays(new Workspace().context()).read(phrase);
    return day === null ? null : Dates.format(day);
  }
}

describe("a day that has been", () => {
  it.each([
    ["today", "2026-12-17"],
    ["Yesterday", "2026-12-16"],
    ["3 days ago", "2026-12-14"],
    ["a week ago", "2026-12-10"],
    ["2 months ago", "2026-10-17"],
    ["1 year ago", "2025-12-17"],
    ["thursday", "2026-12-17"],
    ["last thursday", "2026-12-10"],
    ["fri", "2026-12-11"],
    ["last  Friday", "2026-12-11"],
    ["dec 14", "2026-12-14"],
    ["dec 28", "2025-12-28"],
    ["12/28", "2025-12-28"],
    ["2026-12-01", "2026-12-01"],
  ])("is read from %j", (phrase, day) => {
    expect(Phrases.read(phrase)).toBe(day);
  });

  it.each([
    "",
    "soonish",
    "tomorrow",
    "next friday",
    "in 3 days",
    "dec 28 2026",
    "every day",
    "yesterday 9am",
  ])("is not read from %j", (phrase) => {
    expect(Phrases.read(phrase)).toBeNull();
  });
});
