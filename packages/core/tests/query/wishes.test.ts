/** @file Tests for what would make a task match a query. */

import { describe, expect, it } from "vitest";

import {
  parseQuery,
  TimeZone,
  waysToMatch,
  type QueryContext,
  type Wish,
} from "../../src/index.ts";
import { lineContext, makeProject, makeTask, TODAY } from "../context.ts";

const context: QueryContext = {
  today: TODAY,
  zone: new TimeZone("UTC"),
  projects: new Map([
    ["inbox", makeProject({ id: "inbox", name: "Inbox", isInbox: true })],
  ]),
  sections: new Map(),
};

/** The ways a plain task of priority 4 with the label `old` can match a query. */
function wishes(query: string): readonly (readonly Wish[])[] {
  const [node] = parseQuery(query, lineContext());
  if (node === undefined) {
    throw new Error("There is no query");
  }
  const task = makeTask({ projectId: "inbox", labels: ["old"], priority: 4 });
  return waysToMatch(task, node, context);
}

describe("waysToMatch", () => {
  it.each<[string, readonly Wish[]]>([
    ["#Inbox & no date", []],
    ["@home", [{ kind: "label", name: "home" }]],
    ['#"Big Trip"', [{ kind: "project", name: "Big Trip" }]],
    ["##Trip", [{ kind: "project", name: "Trip" }]],
    ["p1", [{ kind: "priority", priority: 1 }]],
    ["due: 2027-01-05", [{ kind: "due", date: "2027-01-05" }]],
    ["deadline: 2027-01-05", [{ kind: "deadline", date: "2027-01-05" }]],
    ["no labels", [{ kind: "unlabel", name: null }]],
    ["!@old", [{ kind: "unlabel", name: "old" }]],
    [
      "@home & p1",
      [
        { kind: "label", name: "home" },
        { kind: "priority", priority: 1 },
      ],
    ],
    ["overdue | @home", [{ kind: "label", name: "home" }]],
  ])("reads %s", (query, expected) => {
    expect(wishes(query)).toStrictEqual([expected]);
  });

  it.each([
    "overdue",
    "search: boat",
    "@home*",
    "due before: 2027-01-05",
    "due: 2027-01-05 at 10:00",
    "!no date",
    "!(@old & p4)",
    "mine & overdue",
    "@home & overdue",
  ])("does not guess at %s", (query) => {
    expect(wishes(query)).toStrictEqual([]);
  });

  it("gives every way there is", () => {
    expect(wishes("(#Gone | @home) & p1")).toStrictEqual([
      [
        { kind: "project", name: "Gone" },
        { kind: "priority", priority: 1 },
      ],
      [
        { kind: "label", name: "home" },
        { kind: "priority", priority: 1 },
      ],
    ]);
  });

  it("does not take a task from someone to make it the user's", () => {
    const [node] = parseQuery("mine", lineContext());
    const task = makeTask({ projectId: "inbox", assigneeId: "sam" });
    expect(
      node === undefined
        ? null
        : waysToMatch(task, node, { ...context, userId: "ana" }),
    ).toStrictEqual([]);
  });
});
