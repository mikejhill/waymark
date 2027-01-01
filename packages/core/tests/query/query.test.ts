/** @file Tests for the query language: parsing, errors, and evaluation (P2). */

import { describe, expect, it } from "vitest";

import {
  QueryDates,
  QueryMatcher,
  QueryParser,
  QueryError,
  TimeZone,
  type LineContext,
  type QueryContext,
  type QueryNode,
  type Task,
  type Due,
} from "../../src/index.ts";
import { TermParser } from "../../src/query/term-parser.ts";
import { TODAY, Sample } from "../context.ts";

/** Runs queries on the sample tasks. */
class Queries {
  /** The part of a query an error points at: from where, and up to where. */
  static errorSpan(query: string): readonly [number, number] | null {
    try {
      QueryParser.parse(query, Sample.lineContext());
    } catch (error: unknown) {
      return error instanceof QueryError ? [error.position, error.end] : null;
    }
    return null;
  }

  /** A due date, with a time or without. */
  static due(date: string, time: string | null = null): Due {
    return {
      date,
      time,
      recurrence: null,
      text: date,
    };
  }

  /** Ids of tasks matching the first list of a query. */
  static ids(query: string): string[] {
    const [node] = QueryParser.parse(query, Sample.lineContext());
    if (node === undefined) {
      throw new Error("no list");
    }
    return TASKS.filter((task) =>
      QueryMatcher.matches(task, node, context),
    ).map((task) => task.id);
  }
}

const context: QueryContext = {
  today: TODAY,
  zone: new TimeZone("UTC"),
  focus: new Set(["undated"]),
  projects: new Map([
    ["inbox", Sample.project({ id: "inbox", name: "Inbox", isInbox: true })],
    ["home", Sample.project({ id: "home", name: "Home" })],
    [
      "garden",
      Sample.project({ id: "garden", name: "Garden", parentId: "home" }),
    ],
    ["rd", Sample.project({ id: "rd", name: "R&D" })],
  ]),
  sections: new Map([
    ["s1", Sample.section({ id: "s1", name: "Errands", projectId: "home" })],
  ]),
};

const TASKS: readonly Task[] = [
  Sample.task({
    id: "overdue",
    due: Queries.due("2026-12-10"),
    priority: 1,
    labels: ["bills"],
  }),
  Sample.task({
    id: "today",
    due: Queries.due("2026-12-17", "09:00"),
    projectId: "home",
    sectionId: "s1",
  }),
  Sample.task({
    id: "tomorrow",
    due: Queries.due("2026-12-18"),
    projectId: "garden",
    labels: ["outside"],
  }),
  Sample.task({
    id: "later",
    due: Queries.due("2027-01-05"),
    deadline: "2027-01-10",
    parentId: "today",
  }),
  Sample.task({
    id: "undated",
    title: "Read the manual",
    description: "chapter on pumps",
    projectId: "rd",
  }),
  Sample.task({
    id: "heading",
    uncompletable: true,
    createdAt: "2026-12-17T08:00:00.000Z",
  }),
];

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
    ["focus", ["undated"]],
    ["!focus & no date", ["heading"]],
  ])("%s matches %j", (query, expected) => {
    expect(Queries.ids(query)).toStrictEqual(expected);
  });

  it("splits comma-separated lists", () => {
    expect(
      QueryParser.parse("today, overdue, p1", Sample.lineContext()),
    ).toHaveLength(3);
  });

  it("matches recurring tasks", () => {
    const [node] = QueryParser.parse("recurring", Sample.lineContext());
    const recurring = Sample.task({
      due: {
        ...Queries.due("2026-12-17"),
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
    expect(
      node !== undefined && QueryMatcher.matches(recurring, node, context),
    ).toBe(true);
  });
});

describe("terms with only a space between them", () => {
  /** What each name in a query is, and whether the term is turned around. */
  const termsIn = (
    query: string,
    names: Partial<LineContext> = {},
  ): readonly string[] => {
    const read = (node: QueryNode): string[] => {
      switch (node.kind) {
        case "and":
        case "or":
          return [...read(node.left), ...read(node.right)];
        case "not":
          return read(node.operand).map((each) => `not ${each}`);
        case "term":
          return [query.slice(node.start, node.end)];
      }
    };
    return QueryParser.parse(query, Sample.lineContext(names)).flatMap(read);
  };

  it.each([
    ["#Home today", ["today"]],
    ["today #home", ["today"]],
    ["@outside ##Home", ["tomorrow"]],
    ["##Home !@outside", ["today"]],
    ["##Home !today", ["tomorrow"]],
    ["#Home /Errands", ["today"]],
    ["(today | overdue) p1", ["overdue"]],
    ["p1 (today | overdue)", ["overdue"]],
    ["overdue | ##Home tomorrow", ["overdue", "tomorrow"]],
    ["7 days p1", ["overdue"]],
    ["@bills search: bills", []],
  ])("all have to match: %s", (query, expected) => {
    expect(Queries.ids(query)).toStrictEqual(expected);
  });

  it.each([
    ["#Home Improvement @a", ["#Home Improvement", "@a"]],
    ["#Home Sale @a", ["#Home Sale", "@a"]],
    ["# Home @a", ["# Home", "@a"]],
    ["#Meeting notes today", ["#Meeting", "notes", "today"]],
    ["no date no labels #Home", ["no date", "no labels", "#Home"]],
    ["due: next week overdue", ["due: next week", "overdue"]],
    ["due before: 5 january p1", ["due before: 5 january", "p1"]],
    ["@a due before : friday", ["@a", "due before : friday"]],
    ["+sam lee -7 days", ["+sam lee", "-7 days"]],
    ['#"Home today" p1', ['#"Home today"', "p1"]],
    ["#Home \\@work p1", ["#Home \\@work", "p1"]],
    ["#Home \\today", ["#Home \\today"]],
    ["#AC / DC @a", ["#AC / DC", "@a"]],
    ["#Hurry ! now", ["#Hurry ! now"]],
    ["search: milk @store today", ["search: milk @store today"]],
    ["team: Crew @a", ["team: Crew", "@a"]],
    ["@a !#Home !p1", ["@a", "not #Home", "not p1"]],
  ])("are told apart in %s", (query, expected) => {
    expect(termsIn(query)).toStrictEqual(expected);
  });

  it.each([
    ["#Meeting notes", { projects: ["Meeting notes"] }],
    ["##Plan p1", { projects: ["Plan", "plan P1"] }],
    ["#Lists @home", { projects: ["Lists @home"] }],
    ["#Meet* notes", { projects: ["Meeting notes"] }],
    ["/Due today", { sections: new Map([["home", ["Due today"]]]) }],
    ["@to all", { labels: ["to all"] }],
    ["+Sam Today", { people: new Map([["", ["Sam Today"]]]) }],
    ["team: Crew today", { teams: ["Crew today"] }],
    ["#Ready ! p1", { projects: ["Ready ! p1"] }],
  ])("are one term where that is a name: %s", (query, names) => {
    expect(termsIn(query, names)).toStrictEqual([query]);
    expect(termsIn(`${query} overdue`, names)).toStrictEqual([
      query,
      "overdue",
    ]);
  });

  it.each([
    ["today !p1", "today & !p1"],
    ["p1 !today", "p1 & !today"],
    ["today !p1 !no date overdue", "today & !p1 & !no date & overdue"],
    ["@work !p1 today", "@work & !p1 & today"],
    ["p1 ! p2 today", "p1 & ! p2 & today"],
    ["@work ! @home", "@work & ! @home"],
    ["p1 !(p2 | p3)", "p1 & !(p2 | p3)"],
    ["p1 ! (p2 | p3) today", "p1 & ! (p2 | p3) & today"],
    ["p1 # Home", "p1 & # Home"],
    ["p1 !@ work today", "p1 & !@ work & today"],
    ["@work # Home", "@work & # Home"],
    ["#Home / Yard p1", "#Home & / Yard & p1"],
  ])("can have a not or a sign by itself before them: %s", (query, same) => {
    const names = { labels: ["work", "home"], projects: ["Home"] };
    expect(termsIn(query, names)).toStrictEqual(termsIn(same, names));
  });

  it.each(["p1 ", "@a ", "#Home ", "team: x ", "!p1 ", "# Home "])(
    "do not take long to read when a valid one is repeated: %s",
    (term) => {
      const names = {
        labels: Array.from({ length: 300 }, (_, at) => `label ${String(at)}`),
        projects: ["Home"],
        teams: ["x"],
      };
      const query = `today ${term.repeat(Math.floor(1_000 / term.length))}`;
      const start = performance.now();
      QueryParser.parse(query, Sample.lineContext(names));
      expect(performance.now() - start).toBeLessThan(300);
    },
  );

  it("do not take long to read with many wildcards", () => {
    const names = { projects: [`${"a".repeat(60)} x`] };
    const start = performance.now();
    expect(termsIn(`#${"*a".repeat(20)}* p1`, names)).toHaveLength(2);
    expect(termsIn(`#${"*a".repeat(4_000)}`, names)).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(300);
  });

  it.each([
    ["#*a*b", "xaxb", true],
    ["#*a*b", "xbxa", false],
    ["#a*a", "a", false],
    ["#a**a", "aa", true],
    ["#*(x)*", "1 (X) 2", true],
    ["#*ab*b*", "aab", false],
    ["#*", "anything", true],
  ])("match a name with wildcards: %s and %s", (written, name, isMatch) => {
    const pattern = TermParser.namePattern(written.slice(1));
    expect(pattern.test(name)).toBe(isMatch);
  });

  it.each([120, 121])(
    "match the longest name with a wildcard at each of %d places",
    (count) => {
      const written = Array.from({ length: count }, () => "a").join("*");
      const pattern = TermParser.namePattern(written);
      expect(pattern.test("a".repeat(120))).toBe(count <= 120);
      expect(
        TermParser.namePattern(`*${"a*".repeat(120)}`).test("a".repeat(120)),
      ).toBe(true);
    },
  );

  it("do not take long to read, however many there are", () => {
    const words = "today milk ".repeat(90);
    const start = performance.now();
    expect(Queries.errorSpan(words)).not.toBeNull();
    expect(Queries.errorSpan(`#${words}`)).not.toBeNull();
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});

describe("the order a query asks for", () => {
  it.each([
    ["today", "smart"],
    ["p1 & (@a | !no date)", "smart"],
    ["next 2 days", "smart"],
    ["overdue", "smart"],
    ["!no time", "smart"],
    ["today | deadline before: friday", "smart"],
    ["deadline before: friday", "deadline"],
    ["!no deadline", "deadline"],
    ["@bills & !#Home", "priority"],
    ["focus | p1", "priority"],
    ["created: today", "priority"],
    ["@bills, today", "smart"],
  ])("%s: %s", (query, order) => {
    expect(
      QueryDates.orderOf(QueryParser.parse(query, Sample.lineContext())),
    ).toBe(order);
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
    const [node] = QueryParser.parse(query, Sample.lineContext());
    const task = Sample.task({ title: "Trim the copper wick" });
    expect(
      node !== undefined && QueryMatcher.matches(task, node, context),
    ).toBe(found);
  });
});

describe("days and times", () => {
  /** Whether a query finds a task. */
  const finds = (query: string, task: Task, zone = "UTC"): boolean =>
    QueryParser.parse(query, Sample.lineContext()).some((node) =>
      QueryMatcher.matches(task, node, {
        ...context,
        zone: new TimeZone(zone),
      }),
    );

  it("takes the day a task was created on where the account is", () => {
    // Eight in the evening of the 17th in New York.
    const task = Sample.task({
      id: "late",
      createdAt: "2026-12-18T01:00:00.000Z",
    });
    expect(finds("created: today", task, "America/New_York")).toBe(true);
    expect(finds("created: today", task)).toBe(false);
  });

  it("finds a task without a time on that day only when it asks for no time", () => {
    const allDay = Sample.task({ id: "day", due: Queries.due("2026-12-17") });
    const timed = Sample.task({
      id: "nine",
      due: Queries.due("2026-12-17", "09:00"),
    });
    expect(finds("due: today 9am", timed)).toBe(true);
    expect(finds("due: today 9am", allDay)).toBe(false);
    expect(finds("due before: today 5pm", allDay)).toBe(false);
    expect(finds("due: today", allDay)).toBe(true);
  });
});

describe("search over comments", () => {
  it("matches text in a task's comments", () => {
    const [node] = QueryParser.parse("search: hinge", Sample.lineContext());
    const task = Sample.task({ id: "gate", title: "Fix gate" });
    const withComments = {
      ...context,
      comments: new Map([["gate", "The HINGE is bent"]]),
    };
    expect(
      node !== undefined && QueryMatcher.matches(task, node, context),
    ).toBe(false);
    expect(
      node !== undefined && QueryMatcher.matches(task, node, withComments),
    ).toBe(true);
  });
});

describe("errors", () => {
  it.each([
    ["", 0, 0],
    ["today &", 7, 7],
    ["(today", 0, 1],
    ["today )", 6, 7],
    ["today & | p1", 8, 9],
    ["today & milk  | p1", 8, 12],
    ["today milk", 0, 10],
    ["p1 & date: someday", 5, 18],
    ['#"Unclosed', 1, 2],
    ["(today) milk", 8, 12],
    ["#Home milk: p1 due: someday", 15, 27],
  ])("rejects %j from %i to %i", (query, start, end) => {
    expect(Queries.errorSpan(query)).toStrictEqual([start, end]);
  });

  it("suggests search for unknown words", () => {
    expect(() => QueryParser.parse("milk", Sample.lineContext())).toThrow(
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
    Sample.task({ id: "free" }),
    Sample.task({ id: "ana", assigneeId: "u1" }),
    Sample.task({ id: "sam", assigneeId: "u2" }),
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
    const [node] = QueryParser.parse(query, Sample.lineContext());
    expect(
      tasks
        .filter(
          (task) =>
            node !== undefined && QueryMatcher.matches(task, node, people),
        )
        .map(({ id }) => id),
    ).toStrictEqual(ids);
  });
});
