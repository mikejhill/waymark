/** @file Tests for display options: grouping, sorting, completed tasks, and the Completed view. */

import { describe, expect, it } from "vitest";

import {
  LabelNames,
  ProjectActions,
  TaskActions,
  TaskLineActions,
  EntityActions,
  arrange,
  completedFor,
  DEFAULT_DISPLAY,
  displayOf,
  ReadingContexts,
  resolveView,
  setDisplay,
  viewKey,
  type DisplayOptions,
  type ResolvedView,
  type ViewRef,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

/** Group titles with their task titles. */
function outline(view: ResolvedView): [string | null, string[]][] {
  return view.groups.map((group) => [
    group.title,
    group.nodes.map((node) => node.task.title),
  ]);
}

/** A workspace with tasks over dates, priorities, projects, and labels. */
function seeded(): Workspace {
  const ws = new Workspace();
  ws.run(new ProjectActions(ws.context()).add("Home", null));
  for (const line of [
    "Pay bill yesterday p2",
    "Call bank today p1 @phone",
    "Buy paint friday #Home @errands @phone",
    "Someday idea",
  ]) {
    ws.run(new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS));
  }
  return ws;
}

/** Resolve and arrange a view with options. */
function shown(
  ws: Workspace,
  ref: ViewRef,
  options: Partial<DisplayOptions>,
): ResolvedView {
  const display = { ...DEFAULT_DISPLAY, ...options };
  return arrange(
    resolveView(ws.state, ref, ws.now),
    display,
    display.showCompleted ? completedFor(ws.state, ref, ws.now) : [],
    { state: ws.state, today: new ReadingContexts(ws.state).localDate(ws.now) },
  );
}

const ALL: ViewRef = { kind: "query", query: "all" };

describe("arrange", () => {
  it("keeps the view's own groups and order by default", () => {
    const ws = seeded();
    const ref: ViewRef = { kind: "builtin", id: "today" };
    expect(outline(shown(ws, ref, {}))).toStrictEqual(
      outline(resolveView(ws.state, ref, ws.now)),
    );
  });

  it("groups by date with overdue first and undated tasks last", () => {
    expect(outline(shown(seeded(), ALL, { grouping: "date" }))).toStrictEqual([
      ["Overdue", ["Pay bill"]],
      ["Today · Thurs, Dec 17", ["Call bank"]],
      ["Tomorrow · Fri, Dec 18", ["Buy paint"]],
      ["No Date", ["Someday idea"]],
    ]);
  });

  it("groups by priority, most urgent first", () => {
    expect(
      outline(shown(seeded(), ALL, { grouping: "priority" })).map(
        ([title]) => title,
      ),
    ).toStrictEqual(["Priority 1", "Priority 2", "Priority 4"]);
  });

  it("groups by project with the Inbox first", () => {
    expect(
      outline(shown(seeded(), ALL, { grouping: "project" })),
    ).toStrictEqual([
      ["Inbox", ["Pay bill", "Call bank", "Someday idea"]],
      ["Home", ["Buy paint"]],
    ]);
  });

  it("lists a task under each of its labels, and unlabeled tasks last", () => {
    expect(outline(shown(seeded(), ALL, { grouping: "label" }))).toStrictEqual([
      ["@errands", ["Buy paint"]],
      ["@phone", ["Call bank", "Buy paint"]],
      ["No Label", ["Pay bill", "Someday idea"]],
    ]);
  });

  it("puts everything in one group when grouping is none", () => {
    const view = shown(
      seeded(),
      { kind: "builtin", id: "today" },
      {
        grouping: "none",
      },
    );
    expect(outline(view)).toStrictEqual([[null, ["Pay bill", "Call bank"]]]);
  });

  it("sorts by name, in either direction", () => {
    const names = (descending: boolean): string[] =>
      shown(seeded(), ALL, { sorting: "name", descending }).groups.flatMap(
        (group) => group.nodes.map((node) => node.task.title),
      );
    expect(names(false)).toStrictEqual([
      "Buy paint",
      "Call bank",
      "Pay bill",
      "Someday idea",
    ]);
    expect(names(true)).toStrictEqual([...names(false)].reverse());
  });

  it("adds a Completed group, newest first, only when asked", () => {
    const ws = seeded();
    ws.run(
      new TaskActions(ws.context()).toggleComplete(ws.task("Someday idea")),
    );
    const inbox: ViewRef = { kind: "builtin", id: "inbox" };
    expect(outline(shown(ws, inbox, {})).at(-1)?.[0]).not.toBe("Completed");
    expect(
      outline(shown(ws, inbox, { showCompleted: true })).at(-1),
    ).toStrictEqual(["Completed", ["Someday idea"]]);
  });
});

describe("completedFor", () => {
  it("finds completed tasks for project, query, label, and saved views", () => {
    const ws = seeded();
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Buy paint")));
    ws.run(new EntityActions(ws.context()).addView("Errands", "@errands"));
    const savedId = [...ws.state.view.keys()][0] ?? "";
    const titles = (ref: ViewRef): string[] =>
      completedFor(ws.state, ref, ws.now).map((task) => task.title);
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
    const ws = seeded();
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Call bank")));
    const view = resolveView(ws.state, { kind: "completed" }, ws.now);
    expect(view.title).toBe("Completed");
    expect(outline(view)).toStrictEqual([
      ["Today · Thurs, Dec 17", ["Call bank"]],
    ]);
  });
});

describe("display settings", () => {
  it("names the key each view saves under, and none for ad hoc views", () => {
    const ws = seeded();
    ws.run(new LabelNames(ws.context()).add("solo"));
    const labelId =
      [...ws.state.label.values()].find((label) => label.name === "solo")?.id ??
      "";
    expect(viewKey(ws.state, { kind: "builtin", id: "today" })).toBe("today");
    expect(viewKey(ws.state, { kind: "project", id: "p1" })).toBe("project/p1");
    expect(viewKey(ws.state, { kind: "saved", id: "v1" })).toBe("view/v1");
    expect(viewKey(ws.state, { kind: "label", name: "solo" })).toBe(
      `label/${labelId}`,
    );
    expect(viewKey(ws.state, { kind: "label", name: "missing" })).toBeNull();
    expect(viewKey(ws.state, ALL)).toBeNull();
    expect(viewKey(ws.state, { kind: "completed" })).toBeNull();
  });

  it("saves options on first change and updates them after", () => {
    const ws = seeded();
    expect(displayOf(ws.state, "today")).toStrictEqual(DEFAULT_DISPLAY);
    const first = ws.run(
      setDisplay(ws.context(), "today", { grouping: "label" }),
    );
    expect(first[0]?.type).toBe("put");
    const second = ws.run(
      setDisplay(ws.context(), "today", { showCompleted: true }),
    );
    expect(second[0]?.type).toBe("update");
    expect(displayOf(ws.state, "today")).toStrictEqual({
      ...DEFAULT_DISPLAY,
      grouping: "label",
      showCompleted: true,
    });
    expect(displayOf(ws.state, null)).toStrictEqual(DEFAULT_DISPLAY);
  });
});
