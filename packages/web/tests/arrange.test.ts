/** @file Tests for display options: grouping, sorting, completed tasks, and the Completed view. */

import { describe, expect, it } from "vitest";

import {
  LabelNames,
  ProjectActions,
  TaskActions,
  TaskLineActions,
  EntityActions,
  Arranger,
  CompletedTasks,
  DEFAULT_DISPLAY,
  Displays,
  ReadingContexts,
  ViewResolver,
  SettingActions,
  type DisplayOptions,
  type ResolvedView,
  type ViewRef,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Fills a workspace, and arranges its views. */
class Arranged {
  static readonly all: ViewRef = { kind: "query", query: "all" };

  /** Group titles with their task titles. */
  static outline(view: ResolvedView): [string | null, string[]][] {
    return view.groups.map((group) => [
      group.title,
      group.nodes.map((node) => node.task.title),
    ]);
  }

  /** A workspace with tasks over dates, priorities, projects, and labels. */
  static seeded(): Workspace {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    for (const line of [
      "Pay bill yesterday p2",
      "Call bank today p1 @phone",
      "Buy paint friday #Home @errands @phone",
      "Someday idea",
    ]) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    return ws;
  }

  /** An Inbox where sub-tasks are more urgent than the tasks they are under. */
  static nested(): Workspace {
    const ws = new Workspace();
    for (const [line, parent] of [
      ["Paint p3 @deck @tools", null],
      ["Mow p2", null],
      ["Prime p4", "Paint"],
      ["Sand p1", "Paint"],
      ["Buy grit p1 today", "Sand"],
    ] as const) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
          parent === null ? {} : { parentId: ws.task(parent).id },
        ),
      );
    }
    return ws;
  }

  /** Resolve and arrange a view with options. */
  static shown(
    ws: Workspace,
    ref: ViewRef,
    options: Partial<DisplayOptions>,
  ): ResolvedView {
    const display = { ...DEFAULT_DISPLAY, ...options };
    return new Arranger({
      state: ws.state,
      today: new ReadingContexts(ws.state).localDate(ws.now),
    }).arrange(
      new ViewResolver(ws.state).resolve(ref, ws.now),
      display,
      display.showCompleted ? new CompletedTasks(ws.state).of(ref, ws.now) : [],
    );
  }
}

describe("arrange", () => {
  it("keeps the view's own groups and order by default", () => {
    const ws = Arranged.seeded();
    const ref: ViewRef = { kind: "builtin", id: "today" };
    expect(Arranged.outline(Arranged.shown(ws, ref, {}))).toStrictEqual(
      Arranged.outline(new ViewResolver(ws.state).resolve(ref, ws.now)),
    );
  });

  it("groups by date with overdue first and undated tasks last", () => {
    expect(
      Arranged.outline(
        Arranged.shown(Arranged.seeded(), Arranged.all, { grouping: "date" }),
      ),
    ).toStrictEqual([
      ["Overdue", ["Pay bill"]],
      ["Today · Thurs, Dec 17", ["Call bank"]],
      ["Tomorrow · Fri, Dec 18", ["Buy paint"]],
      ["No Date", ["Someday idea"]],
    ]);
  });

  it("groups by priority, most urgent first", () => {
    expect(
      Arranged.outline(
        Arranged.shown(Arranged.seeded(), Arranged.all, {
          grouping: "priority",
        }),
      ).map(([title]) => title),
    ).toStrictEqual(["Priority 1", "Priority 2", "Priority 4"]);
  });

  it("groups by project with the Inbox first", () => {
    expect(
      Arranged.outline(
        Arranged.shown(Arranged.seeded(), Arranged.all, {
          grouping: "project",
        }),
      ),
    ).toStrictEqual([
      ["Inbox", ["Call bank", "Pay bill", "Someday idea"]],
      ["Home", ["Buy paint"]],
    ]);
  });

  it("lists a task under each of its labels, and unlabeled tasks last", () => {
    expect(
      Arranged.outline(
        Arranged.shown(Arranged.seeded(), Arranged.all, { grouping: "label" }),
      ),
    ).toStrictEqual([
      ["@errands", ["Buy paint"]],
      ["@phone", ["Call bank", "Buy paint"]],
      ["No Label", ["Pay bill", "Someday idea"]],
    ]);
  });

  it("puts everything in one group when grouping is none", () => {
    const view = Arranged.shown(
      Arranged.seeded(),
      { kind: "builtin", id: "today" },
      {
        grouping: "none",
      },
    );
    expect(Arranged.outline(view)).toStrictEqual([
      [null, ["Call bank", "Pay bill"]],
    ]);
  });

  it("sorts by name, in either direction", () => {
    const names = (descending: boolean): string[] =>
      Arranged.shown(Arranged.seeded(), Arranged.all, {
        sorting: "name",
        descending,
      }).groups.flatMap((group) => group.nodes.map((node) => node.task.title));
    expect(names(false)).toStrictEqual([
      "Buy paint",
      "Call bank",
      "Pay bill",
      "Someday idea",
    ]);
    expect(names(true)).toStrictEqual([...names(false)].reverse());
  });

  it.each<[string, Partial<DisplayOptions>, [string | null, string[]][]]>([
    [
      "sorted",
      { sorting: "priority" },
      [[null, ["Paint", "- Sand", "-- Buy grit", "- Prime", "Mow"]]],
    ],
    [
      "sorted the other way",
      { sorting: "name", descending: true },
      [[null, ["Paint", "- Sand", "-- Buy grit", "- Prime", "Mow"]]],
    ],
    [
      "in one group",
      { grouping: "none" },
      [[null, ["Paint", "- Sand", "-- Buy grit", "- Prime", "Mow"]]],
    ],
    [
      "grouped by priority",
      { grouping: "priority" },
      [
        ["Priority 1", ["Paint", "- Sand", "-- Buy grit", "- Prime"]],
        ["Priority 2", ["Mow"]],
      ],
    ],
    [
      "grouped by label, and sorted",
      { grouping: "label", sorting: "name" },
      [
        ["@deck", ["Paint", "- Prime", "- Sand", "-- Buy grit"]],
        ["@tools", ["Paint", "- Prime", "- Sand", "-- Buy grit"]],
        ["No Label", ["Mow"]],
      ],
    ],
  ])("keeps sub-tasks under their task when %s", (_, options, expected) => {
    const view = Arranged.shown(
      Arranged.nested(),
      { kind: "builtin", id: "inbox" },
      options,
    );
    expect(
      view.groups.map(({ title, nodes }) => [
        title,
        nodes.map(({ task, depth }) =>
          depth === 0 ? task.title : `${"-".repeat(depth)} ${task.title}`,
        ),
      ]),
    ).toStrictEqual(expected);
  });

  it("puts a task where the most urgent of it and its open sub-tasks would be", () => {
    const ws = new Workspace();
    for (const [line, parent] of [
      ["Sweep p1 today", null],
      ["Trip p3 friday", null],
      ["Book p4", "Trip"],
      ["Renew pass p1", "Book"],
      ["Pay fee p2 yesterday", "Trip"],
      ["Shed p3", null],
      ["Fix roof p1 yesterday", "Shed"],
    ] as const) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
          parent === null ? {} : { parentId: ws.task(parent).id },
        ),
      );
    }
    const inbox: ViewRef = { kind: "builtin", id: "inbox" };
    const by = (
      options: Partial<DisplayOptions>,
    ): [string | null, string[]][] =>
      Arranged.outline(Arranged.shown(ws, inbox, options));
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Fix roof")));
    const trip = ["Trip", "Pay fee", "Book", "Renew pass"];
    expect(by({ grouping: "priority", sorting: "smart" })).toStrictEqual([
      ["Priority 1", [...trip, "Sweep"]],
      ["Priority 3", ["Shed"]],
    ]);
    expect(by({ grouping: "date" })[0]).toStrictEqual(["Overdue", trip]);
    // What decides the place changes nothing about the task.
    expect(ws.task("Trip").priority).toBe(3);
    const [first] = Arranged.shown(ws, inbox, { grouping: "date" }).groups;
    expect(first?.nodes[0]?.task).toBe(ws.task("Trip"));
  });

  it("puts a task with a later date under Overdue for a sub-task whose only day is a missed deadline", () => {
    const ws = new Workspace();
    for (const [line, parent] of [
      ["Move friday", null],
      ["Sign lease {yesterday}", "Move"],
      ["Rest today", null],
    ] as const) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
          parent === null ? {} : { parentId: ws.task(parent).id },
        ),
      );
    }
    const inbox: ViewRef = { kind: "builtin", id: "inbox" };
    expect(
      Arranged.outline(Arranged.shown(ws, inbox, { grouping: "date" }))[0],
    ).toStrictEqual(["Overdue", ["Move", "Sign lease"]]);
  });

  it("puts a task by the nearest deadline under it when the rest is the same", () => {
    const ws = new Workspace();
    for (const [line, parent] of [
      ["Plain {2027-03-01}", null],
      ["Holder", null],
      ["Near {2027-02-01}", "Holder"],
      ["Far {2027-04-01}", "Holder"],
    ] as const) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
          parent === null ? {} : { parentId: ws.task(parent).id },
        ),
      );
    }
    expect(
      Arranged.outline(
        Arranged.shown(
          ws,
          { kind: "builtin", id: "inbox" },
          { sorting: "smart" },
        ),
      ),
    ).toStrictEqual([[null, ["Holder", "Near", "Far", "Plain"]]]);
  });

  it("lists the matches of a filter flat, also when a task and its sub-task match", () => {
    const nodes = Arranged.shown(Arranged.nested(), Arranged.all, {
      sorting: "name",
    }).groups.flatMap((group) => group.nodes);
    expect(nodes.map(({ depth }) => depth)).toStrictEqual([0, 0, 0, 0, 0]);
  });

  it("adds a Completed group, newest first, only when asked", () => {
    const ws = Arranged.seeded();
    ws.run(
      new TaskActions(ws.context()).toggleComplete(ws.task("Someday idea")),
    );
    const inbox: ViewRef = { kind: "builtin", id: "inbox" };
    expect(
      Arranged.outline(Arranged.shown(ws, inbox, {})).at(-1)?.[0],
    ).not.toBe("Completed");
    expect(
      Arranged.outline(Arranged.shown(ws, inbox, { showCompleted: true })).at(
        -1,
      ),
    ).toStrictEqual(["Completed", ["Someday idea"]]);
  });
});

describe("completedFor", () => {
  it("finds completed tasks for project, query, label, and saved views", () => {
    const ws = Arranged.seeded();
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Buy paint")));
    ws.run(new EntityActions(ws.context()).addView("Errands", "@errands"));
    const savedId = [...ws.state.view.keys()][0] ?? "";
    const titles = (ref: ViewRef): string[] =>
      new CompletedTasks(ws.state).of(ref, ws.now).map((task) => task.title);
    expect(titles({ kind: "project", id: ws.projectId("Home") })).toStrictEqual(
      ["Buy paint"],
    );
    expect(titles({ kind: "label", name: "phone" })).toStrictEqual([
      "Buy paint",
    ]);
    expect(titles({ kind: "saved", id: savedId })).toStrictEqual(["Buy paint"]);
    expect(titles({ kind: "builtin", id: "upcoming" })).toStrictEqual([
      "Buy paint",
    ]);
    expect(titles({ kind: "trash" })).toStrictEqual([]);
  });
});

describe("Completed view", () => {
  it("lists completed tasks by the day they were completed", () => {
    const ws = Arranged.seeded();
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Call bank")));
    const view = new ViewResolver(ws.state).resolve(
      { kind: "completed" },
      ws.now,
    );
    expect(view.title).toBe("Completed");
    expect(Arranged.outline(view)).toStrictEqual([
      ["Today · Thurs, Dec 17", ["Call bank"]],
    ]);
  });
});

describe("display settings", () => {
  it("names the key each view saves under, and none for ad hoc views", () => {
    const ws = Arranged.seeded();
    ws.run(new LabelNames(ws.context()).add("solo"));
    const labelId =
      [...ws.state.label.values()].find((label) => label.name === "solo")?.id ??
      "";
    expect(new Displays(ws.state).keyOf({ kind: "builtin", id: "today" })).toBe(
      "today",
    );
    expect(new Displays(ws.state).keyOf({ kind: "project", id: "p1" })).toBe(
      "project/p1",
    );
    expect(new Displays(ws.state).keyOf({ kind: "saved", id: "v1" })).toBe(
      "view/v1",
    );
    expect(new Displays(ws.state).keyOf({ kind: "label", name: "solo" })).toBe(
      `label/${labelId}`,
    );
    expect(
      new Displays(ws.state).keyOf({ kind: "label", name: "missing" }),
    ).toBeNull();
    expect(new Displays(ws.state).keyOf(Arranged.all)).toBeNull();
    expect(new Displays(ws.state).keyOf({ kind: "completed" })).toBeNull();
  });

  it("saves options on first change and updates them after", () => {
    const ws = Arranged.seeded();
    expect(new Displays(ws.state).of("today")).toStrictEqual(DEFAULT_DISPLAY);
    const first = ws.run(
      new SettingActions(ws.context()).setDisplay("today", {
        grouping: "label",
      }),
    );
    expect(first[0]?.type).toBe("put");
    const second = ws.run(
      new SettingActions(ws.context()).setDisplay("today", {
        showCompleted: true,
      }),
    );
    expect(second[0]?.type).toBe("update");
    expect(new Displays(ws.state).of("today")).toStrictEqual({
      ...DEFAULT_DISPLAY,
      grouping: "label",
      showCompleted: true,
    });
    expect(new Displays(ws.state).of(null)).toStrictEqual(DEFAULT_DISPLAY);
  });
});
