/** @file Tests for the query language: parsing, errors, and evaluation (P2). */

import { describe, expect, it } from "vitest";

import {
  matches,
  parseQuery,
  QueryError,
  type QueryContext,
  type Task,
  type Due,
} from "../../src/index.js";
import {
  TODAY,
  lineContext,
  makeProject,
  makeSection,
  makeTask,
} from "../context.js";

/** The position a query error reports, or -1 when nothing or something else is thrown. */
function errorPosition(attempt: () => unknown): number {
  try {
    attempt();
  } catch (error: unknown) {
    return error instanceof QueryError ? error.position : -1;
  }
  return -1;
}

const context: QueryContext = {
  today: TODAY,
  projects: new Map([
    ["inbox", makeProject({ id: "inbox", name: "Inbox", isInbox: true })],
    ["home", makeProject({ id: "home", name: "Home" })],
    ["garden", makeProject({ id: "garden", name: "Garden", parentId: "home" })],
    ["rd", makeProject({ id: "rd", name: "R&D" })],
  ]),
  sections: new Map([
    ["s1", makeSection({ id: "s1", name: "Errands", projectId: "home" })],
  ]),
};

const due = (date: string, time: string | null = null): Due => ({
  date,
  time,
  recurrence: null,
  text: date,
});

const TASKS: readonly Task[] = [
  makeTask({
    id: "overdue",
    due: due("2026-12-10"),
    priority: 1,
    labels: ["bills"],
  }),
  makeTask({
    id: "today",
    due: due("2026-12-17", "09:00"),
    projectId: "home",
    sectionId: "s1",
  }),
  makeTask({
    id: "tomorrow",
    due: due("2026-12-18"),
    projectId: "garden",
    labels: ["outside"],
  }),
  makeTask({
    id: "later",
    due: due("2027-01-05"),
    deadline: "2027-01-10",
    parentId: "today",
  }),
  makeTask({
    id: "undated",
    title: "Read the manual",
    description: "chapter on pumps",
    projectId: "rd",
  }),
  makeTask({
    id: "heading",
    uncompletable: true,
    createdAt: "2026-12-17T08:00:00.000Z",
  }),
];

/** Ids of tasks matching the first list of a query. */
function ids(query: string): string[] {
  const [node] = parseQuery(query, lineContext());
  if (node === undefined) {
    throw new Error("no list");
  }
  return TASKS.filter((task) => matches(task, node, context)).map(
    (task) => task.id,
  );
}

describe("evaluation", () => {
  it.each([
    ["today | overdue", ["overdue", "today"]],
    ["today", ["today"]],
    ["tomorrow", ["tomorrow"]],
    ["overdue", ["overdue"]],
    ["no date", ["undated", "heading"]],
    ["!no date", ["overdue", "today", "tomorrow", "later"]],
    ["no time", ["overdue", "tomorrow", "later"]],
    ["7 days", ["overdue", "today", "tomorrow"]],
    ["next 2 days", ["overdue", "today", "tomorrow"]],
    ["-7 days", ["overdue"]],
    ["date: jan 5", ["later"]],
    ["due before: dec 18", ["overdue", "today"]],
    ["date after: tomorrow", ["later"]],
    ["date before: today 10am", ["overdue", "today"]],
    ["date after: today 10am", ["tomorrow", "later"]],
    ["deadline before: jan 11", ["later"]],
    ["no deadline & no date", ["undated", "heading"]],
    ["created: today", ["heading"]],
    [
      "created before: today",
      ["overdue", "today", "tomorrow", "later", "undated"],
    ],
    ["p1", ["overdue"]],
    ["no priority & !no date", ["today", "tomorrow", "later"]],
    ["@bills", ["overdue"]],
    ["@out*", ["tomorrow"]],
    ["no labels & no date", ["undated", "heading"]],
    ["#Home", ["today"]],
    ["##Home", ["today", "tomorrow"]],
    ['#"R&D"', ["undated"]],
    ["#R\\&D", ["undated"]],
    ["#inbox & no date", ["heading"]],
    ["/Errands", ["today"]],
    ["search: pumps", ["undated"]],

    ["subtask", ["later"]],
    ["uncompletable", ["heading"]],
    ["(today | tomorrow) & !#Home", ["tomorrow"]],
    ["all", ["overdue", "today", "tomorrow", "later", "undated", "heading"]],
    ["view all & recurring", []],
  ])("%s matches %j", (query, expected) => {
    expect(ids(query)).toEqual(expected);
  });

  it("splits comma-separated lists", () => {
    expect(parseQuery("today, overdue, p1", lineContext())).toHaveLength(3);
  });

  it("matches recurring tasks", () => {
    const [node] = parseQuery("recurring", lineContext());
    const recurring = makeTask({
      due: {
        ...due("2026-12-17"),
        recurrence: {
          basis: "schedule",
          frequency: "day",
          interval: 1,
          weekdays: [],
          monthDays: [],
          nthWeekday: null,
          month: null,
          anchor: "2026-12-17",
          until: null,
        },
      },
    });
    expect(node !== undefined && matches(recurring, node, context)).toBe(true);
  });
});

describe("search", () => {
  it.each([
    ["search: copper wick", true],
    ["search: wick copper", true],
    ['search: "copper wick"', true],
    ['search: "wick copper"', false],
    ["search: copper lamp", false],
    ['search: trim "copper wick"', true],
    ['search: "copper wick" trim', true],
    ['search: "trim the" "copper wick"', true],
    ['search: trim "wick copper"', false],
    [String.raw`search: \"copper wi`, true],
  ])("%s finds Trim the copper wick: %s", (query, found) => {
    const [node] = parseQuery(query, lineContext());
    const task = makeTask({ title: "Trim the copper wick" });
    expect(node !== undefined && matches(task, node, context)).toBe(found);
  });
});

describe("search over comments", () => {
  it("matches text in a task's comments", () => {
    const [node] = parseQuery("search: hinge", lineContext());
    const task = makeTask({ id: "gate", title: "Fix gate" });
    const withComments = {
      ...context,
      comments: new Map([["gate", "The HINGE is bent"]]),
    };
    expect(node !== undefined && matches(task, node, context)).toBe(false);
    expect(node !== undefined && matches(task, node, withComments)).toBe(true);
  });
});

describe("errors", () => {
  it.each([
    ["", 0],
    ["today &", 7],
    ["(today", 0],
    ["today )", 6],
    ["milk", 0],
    ["today milk", 0],
    ["date: someday", 0],
    ['#"Unclosed', 1],
    ["today today", 0],
  ])("rejects %j at position %i", (query, position) => {
    expect(errorPosition(() => parseQuery(query, lineContext()))).toBe(
      position,
    );
  });

  it("suggests search for unknown words", () => {
    expect(() => parseQuery("milk", lineContext())).toThrow(
      'use "search: milk" to find text',
    );
  });
});

describe("people", () => {
  const people: QueryContext = {
    ...context,
    userId: "u1",
    people: new Map([
      ["u1", "Ana"],
      ["u2", "Sam Lee"],
    ]),
  };
  const tasks = [
    makeTask({ id: "free" }),
    makeTask({ id: "ana", assigneeId: "u1" }),
    makeTask({ id: "sam", assigneeId: "u2" }),
  ];

  it.each([
    ["assigned", ["ana", "sam"]],
    ["unassigned", ["free"]],
    ["mine", ["free", "ana"]],
    ["+me", ["ana"]],
    ["+sam lee", ["sam"]],
    ["+s*", ["sam"]],
    ["assigned & !+me", ["sam"]],
  ])("%s", (query, ids) => {
    const [node] = parseQuery(query, lineContext());
    expect(
      tasks
        .filter((task) => node !== undefined && matches(task, node, people))
        .map(({ id }) => id),
    ).toEqual(ids);
  });
});
