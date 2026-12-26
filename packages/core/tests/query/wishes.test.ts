/** @file Tests for what would make a task match a query. */

import { describe, expect, it } from "vitest";

import {
  QueryParser,
  TimeZone,
  Wishes,
  type QueryContext,
  type Wish,
} from "../../src/index.ts";
import { Sample, TODAY } from "../context.ts";

const context: QueryContext = {
  today: TODAY,
  zone: new TimeZone("UTC"),
  projects: new Map([
    ["inbox", Sample.project({ id: "inbox", name: "Inbox", isInbox: true })],
  ]),
  sections: new Map(),
};

/** Runs queries on a plain task. */
class Queries {
  /** The ways a plain task of priority 4 with the label `old` can match a query. */
  static wishes(query: string): readonly (readonly Wish[])[] {
    const [node] = QueryParser.parse(query, Sample.lineContext());
    if (node === undefined) {
      throw new Error("There is no query");
    }
    const task = Sample.task({
      projectId: "inbox",
      labels: ["old"],
      priority: 4,
    });
    return Wishes.waysToMatch(task, node, context);
  }
}

describe("ways to match a query", () => {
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
    expect(Queries.wishes(query)).toStrictEqual([expected]);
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
    expect(Queries.wishes(query)).toStrictEqual([]);
  });

  it("gives every way there is", () => {
    expect(Queries.wishes("(#Gone | @home) & p1")).toStrictEqual([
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
    const [node] = QueryParser.parse("mine", Sample.lineContext());
    const task = Sample.task({ projectId: "inbox", assigneeId: "sam" });
    expect(
      node === undefined
        ? null
        : Wishes.waysToMatch(task, node, { ...context, userId: "ana" }),
    ).toStrictEqual([]);
  });
});
