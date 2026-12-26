/** @file Tests for built-in views and sort orders. */

import { describe, expect, it } from "vitest";

import {
  BUILTIN_VIEWS,
  parseQuery,
  sortTasks,
  type Due,
} from "../../src/index.ts";
import { lineContext, makeTask } from "../context.ts";

describe("built-in views", () => {
  it.each(BUILTIN_VIEWS)("defines $name with a valid query", (view) => {
    expect(() => parseQuery(view.query, lineContext())).not.toThrow();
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
    makeTask({
      id: "a",
      title: "Zebra",
      order: "a",
      priority: 4,
      due: due("2026-12-18"),
    }),
    makeTask({
      id: "b",
      title: "apple",
      order: "c",
      priority: 1,
      due: due("2026-12-18"),
    }),
    makeTask({
      id: "c",
      title: "Mango",
      order: "b",
      priority: 2,
      due: null,
      createdAt: "2026-11-01T00:00:00Z",
    }),
    makeTask({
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
    ["name", ["b", "d", "c", "a"]],
    ["created", ["c", "a", "b", "d"]],
  ] as const)("sorts by %s", (mode, expected) => {
    expect(sortTasks(tasks, mode).map((task) => task.id)).toStrictEqual(
      expected,
    );
  });
});
