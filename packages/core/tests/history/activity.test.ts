/** @file Tests for how history entries read. */

import { describe, expect, it } from "vitest";

import {
  activityPhrase,
  isActivityEvent,
  type ActivityEvent,
  type ActivityKind,
} from "../../src/index.js";

describe("activityPhrase", () => {
  it.each<[ActivityEvent, ActivityKind, string, string]>([
    ["added", "task", "", "added Rent"],
    ["completed", "task", "", "completed Rent"],
    [
      "changed",
      "task",
      "date and priority",
      "changed the date and priority of Rent",
    ],
    ["moved", "task", "to Work", "moved Rent to Work"],
    ["commented", "comment", "Paid", "commented on Rent: Paid"],
    ["changed", "comment", "Paid", "changed a comment on Rent"],
    ["deleted", "comment", "", "deleted a comment on Rent"],
    ["joined", "member", "Bo", "added Bo to Rent"],
    ["left", "member", "Bo", "removed Bo from Rent"],
    ["left", "member", "", "left Rent"],
  ])("reads %s on a %s (%s)", (event, kind, detail, expected) => {
    const { before, after } = activityPhrase({ event, kind, detail });
    expect(`${before} Rent${after}`).toBe(expected);
  });
});

describe("isActivityEvent", () => {
  it("knows the events and nothing else", () => {
    expect(isActivityEvent("moved")).toBe(true);
    expect(isActivityEvent("exploded")).toBe(false);
  });
});
