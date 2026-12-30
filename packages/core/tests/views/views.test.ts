/** @file Tests for built-in views and sort orders. */

import { describe, expect, it } from "vitest";

import {
  BUILTIN_VIEWS,
  QueryParser,
  TaskSorter,
  type Due,
} from "../../src/index.ts";
import { Sample } from "../context.ts";

describe("built-in views", () => {
  it.each(BUILTIN_VIEWS)("defines $name with a valid query", (view) => {
    expect(() =>
      QueryParser.parse(view.query, Sample.lineContext()),
    ).not.toThrow();
  });
});

describe("sorting", () => {
  const due = (date: string, time: string | null = null): Due => ({
    date,
    time,
    recurrence: null,
    text: "",
  });
  const tasks = [
    Sample.task({
      id: "a",
      title: "Zebra",
      order: "a",
      priority: 4,
      due: due("2026-12-18"),
    }),
    Sample.task({
      id: "b",
      title: "apple",
      order: "c",
      priority: 1,
      due: due("2026-12-18"),
    }),
    Sample.task({
      id: "c",
      title: "Mango",
      order: "b",
      priority: 2,
      due: null,
      createdAt: "2026-11-01T00:00:00Z",
    }),
    Sample.task({
      id: "d",
      title: "Kiwi",
      order: "d",
      priority: 4,
      due: due("2026-12-18", "08:00"),
    }),
  ];

  it.each([
    ["manual", ["a", "c", "b", "d"]],
    ["smart", ["d", "b", "a", "c"]],
    ["priority", ["b", "c", "d", "a"]],
    ["urgent", ["b", "c", "d", "a"]],
    ["name", ["b", "d", "c", "a"]],
    ["created", ["c", "a", "b", "d"]],
  ] as const)("sorts by %s", (mode, expected) => {
    expect(TaskSorter.sort(tasks, mode).map((task) => task.id)).toStrictEqual(
      expected,
    );
  });

  it("puts the nearest deadline before the date only for what is urgent", () => {
    const pair = [
      Sample.task({ id: "early", due: due("2026-12-01") }),
      Sample.task({
        id: "pressing",
        due: due("2026-12-17"),
        deadline: "2026-12-18",
      }),
    ];
    const ids = (mode: "urgent" | "priority" | "deadline"): string[] =>
      TaskSorter.sort(pair, mode).map(({ id }) => id);
    expect(ids("urgent")).toStrictEqual(["pressing", "early"]);
    expect(ids("priority")).toStrictEqual(["early", "pressing"]);
    expect(ids("deadline")).toStrictEqual(["pressing", "early"]);
  });
});
