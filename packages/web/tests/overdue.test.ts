/** @file Tests for catching up: late tasks, and the focus of the day. */

import assert from "node:assert/strict";

import type { Task } from "@waymark/core";
import { WorkspaceStates } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import { PutOffDays } from "../src/ui/put-off-days.ts";
import {
  Arranger,
  BulkActions,
  DEFAULT_DISPLAY,
  DropActions,
  FieldChoices,
  FocusActions,
  FocusLists,
  FoldActions,
  Folds,
  OverdueActions,
  OverdueLists,
  ReadingContexts,
  TaskActions,
  TaskLineActions,
  ViewResolver,
  type BulkResult,
  type DateChange,
  type ResolvedView,
  type TaskGroup,
} from "../src/workspace/index.ts";
import { Workspace, Workspaces } from "./workspace-fixtures.ts";

const TOMORROW: DateChange = { kind: "day", date: "2026-12-18" };

/** Falls behind, and catches up. */
class Behind {
  /** A workspace with a task a line. */
  static with(...lines: readonly string[]): Workspace {
    const ws = new Workspace();
    for (const line of lines) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    return ws;
  }

  /** Every task of a workspace. */
  static tasks(ws: Workspace): Task[] {
    return [...ws.state.task.values()];
  }

  /** Do what was asked, and say what it said. */
  static apply(ws: Workspace, result: BulkResult): string {
    if (!result.ok) {
      return result.error;
    }
    ws.run(result.commands);
    return result.label;
  }

  /** A view as it is shown. */
  static view(ws: Workspace, id: "today" | "upcoming"): ResolvedView {
    return new Folds(ws.state).hide(
      new ViewResolver(ws.state).resolve({ kind: "builtin", id }, ws.now),
      id,
    );
  }

  /** One of a view's groups. */
  static group(
    ws: Workspace,
    id: "today" | "upcoming",
    key: string,
  ): TaskGroup {
    const group = Behind.view(ws, id).groups.find((each) => each.key === key);
    if (group === undefined) {
      throw new Error(`No group ${key}`);
    }
    return group;
  }

  /** What is suggested to focus on. */
  static suggested(ws: Workspace): string[] {
    return new FocusLists(ws.state, ws.now)
      .suggested()
      .map(({ title }) => title);
  }
}

describe("rescheduling late tasks", () => {
  it("gives each the day, and keeps its time and repeat", () => {
    const ws = Behind.with("Bill dec 1 2026 9am", "Water every day");
    const label = Behind.apply(
      ws,
      new OverdueActions(ws.context()).reschedule(Behind.tasks(ws), TOMORROW),
    );
    expect(label).toBe("Rescheduled 2 tasks");
    expect(ws.task("Bill").due).toMatchObject({
      date: "2026-12-18",
      time: "09:00",
    });
    expect(ws.task("Water").due?.date).toBe("2026-12-18");
    expect(ws.task("Water").due?.recurrence).not.toBeNull();
  });

  it("leaves those whose deadline is missed or comes first", () => {
    const ws = Behind.with(
      "Fine yesterday",
      "Missed yesterday {yesterday}",
      "Tight yesterday {today}",
    );
    const label = Behind.apply(
      ws,
      new OverdueActions(ws.context()).reschedule(Behind.tasks(ws), TOMORROW),
    );
    expect(label).toBe("Rescheduled 1 task; left 2 with an earlier deadline");
    expect(ws.task("Fine").due?.date).toBe("2026-12-18");
    expect(ws.task("Missed").due?.date).toBe("2026-12-16");
    expect(ws.task("Tight").due?.date).toBe("2026-12-16");
  });

  it("takes a typed date with its time", () => {
    const ws = Behind.with("Fine yesterday 9am");
    const { due } = ws.draft("x friday 3pm");
    Behind.apply(
      ws,
      new OverdueActions(ws.context()).reschedule(
        Behind.tasks(ws),
        due === null ? { kind: "none" } : { kind: "due", due },
      ),
    );
    expect(ws.task("Fine").due).toMatchObject({
      date: "2026-12-18",
      time: "15:00",
    });
  });

  it("says why nothing moved", () => {
    const ws = Behind.with(
      "A yesterday {yesterday}",
      "B yesterday {yesterday}",
    );
    const actions = new OverdueActions(ws.context());
    const [one] = Behind.tasks(ws);
    expect(
      Behind.apply(
        ws,
        actions.reschedule(one === undefined ? [] : [one], TOMORROW),
      ),
    ).toBe("Its deadline comes first. Use Review.");
    expect(
      Behind.apply(ws, actions.reschedule(Behind.tasks(ws), TOMORROW)),
    ).toBe("Their deadlines come first. Use Review.");
    expect(
      Behind.apply(ws, actions.reschedule(Behind.tasks(ws), { kind: "none" })),
    ).toBe("Pick a day.");
  });
});

describe("reviewing late tasks", () => {
  const today = { year: 2026, month: 12, day: 17 };

  it("starts with missed deadlines, and leaves out what is done", () => {
    const ws = Behind.with(
      "Plain yesterday",
      "Missed yesterday {yesterday}",
      "Done yesterday",
    );
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Done")));
    expect(
      OverdueLists.toReview(Behind.tasks(ws), ws.state, today).map(
        ({ title }) => title,
      ),
    ).toStrictEqual(["Missed", "Plain"]);
  });

  it("leaves out what someone may only look at", () => {
    const ws = Workspaces.team();
    const task = ws.task("Plan");
    expect(OverdueLists.toReview([task], ws.state, today)).toHaveLength(1);
    const member = ws.state.member.get("m-ana");
    assert.ok(member !== undefined, "Ana is not in the project");
    ws.state = WorkspaceStates.withChange(ws.state, {
      kind: "member",
      id: member.id,
      entity: { ...member, role: "viewer" },
    });
    expect(OverdueLists.toReview([task], ws.state, today)).toStrictEqual([]);
  });

  it("can take a deadline off", () => {
    const ws = Behind.with("Missed {yesterday}");
    expect(
      Behind.apply(
        ws,
        new BulkActions(ws.context()).removeDeadline(Behind.tasks(ws)),
      ),
    ).toBe("Removed the deadline of 1 task");
    expect(ws.task("Missed").deadline).toBeNull();
  });

  it.each([
    ["2026-12-17", null],
    ["2026-12-16", null],
    ["2026-12-15", "2 days late"],
    ["2026-11-17", "30 days late"],
  ])("says how late %s is: %s", (iso, text) => {
    expect(OverdueLists.lateness(iso, today)).toBe(text);
  });

  it("asks about what has waited for more than two weeks", () => {
    const ws = Behind.with(
      "Fresh dec 3 2026",
      "Stale dec 2 2026",
      "Missed {yesterday}",
      "Undated",
    );
    const advice = (title: string): string | null =>
      OverdueLists.advice(ws.task(title), today);
    expect(advice("Fresh")).toBeNull();
    expect(advice("Undated")).toBeNull();
    expect(advice("Stale")).toBe(
      "Planned 15 days ago; remove the date if it can wait",
    );
    expect(advice("Missed")).toBe("Its deadline has passed");
  });

  it("offers today, tomorrow, and a week from now", () => {
    expect(
      PutOffDays.from(new Workspace().context()).map(({ name, change }) => [
        name,
        change,
      ]),
    ).toStrictEqual([
      ["Today", { kind: "day", date: "2026-12-17" }],
      ["Tomorrow", TOMORROW],
      ["In a Week", { kind: "day", date: "2026-12-24" }],
    ]);
  });
});

describe("skipping to the next date", () => {
  it("takes what is skipped out of the focus", () => {
    const ws = Behind.with("Water every week", "Once today");
    ws.run(new FocusActions(ws.context()).set(Behind.tasks(ws), true));
    Behind.apply(ws, new BulkActions(ws.context()).skip(Behind.tasks(ws)));
    const actions = new FocusActions(ws.context());
    expect(actions.holds([ws.task("Water")])).toBe(false);
    expect(actions.holds([ws.task("Once")])).toBe(true);
  });

  it("moves repeating tasks on without completing them", () => {
    const ws = Behind.with("Water every day", "Once today");
    const label = Behind.apply(
      ws,
      new BulkActions(ws.context()).skip(Behind.tasks(ws)),
    );
    expect(label).toBe("Skipped to the next date of 1 task");
    expect(ws.task("Water")).toMatchObject({
      due: { date: "2026-12-18" },
      completionCount: 0,
    });
    expect(ws.task("Once").due?.date).toBe("2026-12-17");
    expect(
      Behind.apply(ws, new BulkActions(ws.context()).skip([ws.task("Once")])),
    ).toBe("There is no next date to skip to.");
  });
});

describe("the focus of the day", () => {
  it("takes tasks in, and out once all are in it", () => {
    const ws = Behind.with("One", "Two");
    const toggle = (...titles: readonly string[]): string =>
      Behind.apply(
        ws,
        new BulkActions(ws.context()).toggleFocus(
          titles.map((title) => ws.task(title)),
        ),
      );
    expect(toggle("One")).toBe("Added 1 task to today’s focus");
    expect(toggle("One", "Two")).toBe("Added 2 tasks to today’s focus");
    expect(toggle("One", "Two")).toBe("Removed 2 tasks from today’s focus");
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("One")));
    expect(toggle("One")).toBe("Only open tasks can be in the focus.");
  });

  it("can be asked for in a query", () => {
    const ws = Behind.with("One", "Two");
    ws.run(new FocusActions(ws.context()).set([ws.task("Two")], true));
    const { groups } = new ViewResolver(ws.state).resolve(
      { kind: "query", query: "focus" },
      ws.now,
    );
    expect(
      groups.flatMap(({ nodes }) => nodes.map(({ task }) => task.title)),
    ).toStrictEqual(["Two"]);
  });

  it("suggests deadlines, then first priorities, and three at most", () => {
    const ws = Behind.with(
      "Low today",
      "First today p1",
      "Second yesterday p1",
      "Third today p1",
      "Due {today}",
    );
    expect(Behind.suggested(ws)[0]).toBe("Due");
    expect(Behind.suggested(ws)).toHaveLength(3);
    expect(Behind.suggested(ws)).not.toContain("Low");
  });

  it("suggests nothing for the sake of it, or once it was turned down", () => {
    expect(Behind.suggested(Behind.with("Low today"))).toStrictEqual([]);
    const ws = Behind.with("First today p1");
    expect(Behind.suggested(ws)).toStrictEqual(["First"]);
    ws.run(new FocusActions(ws.context()).set([], true));
    expect(Behind.suggested(ws)).toStrictEqual([]);
  });

  it("takes in what is dropped on it, and lets go of what is dropped elsewhere", () => {
    const ws = Behind.with("One today", "Two today", "Idea");
    ws.run(new FocusActions(ws.context()).set([ws.task("One")], true));
    ws.run(
      new DropActions(ws.context()).one(
        ws.task("Two"),
        Behind.group(ws, "today", "today"),
        Behind.group(ws, "today", "focus"),
        null,
      ),
    );
    expect(Behind.group(ws, "today", "focus").nodes).toHaveLength(2);
    ws.run(new FocusActions(ws.context()).set([ws.task("Idea")], true));
    const focus = Behind.group(ws, "today", "focus");
    ws.run(
      new DropActions(ws.context()).all(
        ["One", "Idea"].map((title) => ({
          task: ws.task(title),
          from: focus,
        })),
        Behind.group(ws, "today", "today"),
        null,
      ),
    );
    expect(
      Behind.group(ws, "today", "focus").nodes.map(({ task }) => task.title),
    ).toStrictEqual(["Two"]);
    expect(ws.task("Idea").due?.date).toBe("2026-12-17");
  });

  it("plans nothing when a task is dropped where it was for its deadline", () => {
    const ws = Behind.with("Taxes dec 25 {today}");
    const today = Behind.group(ws, "today", "today");
    expect(
      new DropActions(ws.context()).one(ws.task("Taxes"), today, today, null),
    ).toStrictEqual([]);
  });

  it.each([
    ["none", ["Focus", "Other"]],
    ["priority", ["Focus", "Priority 1"]],
    ["date", ["Focus", "Overdue"]],
  ] as const)("stays first when Today is grouped by %s", (grouping, titles) => {
    const ws = Behind.with("Low today", "Late yesterday p1");
    ws.run(new FocusActions(ws.context()).set([ws.task("Low")], true));
    const view = new Arranger({
      state: ws.state,
      today: new ReadingContexts(ws.state).localDate(ws.now),
    }).arrange(
      new ViewResolver(ws.state).resolve(
        { kind: "builtin", id: "today" },
        ws.now,
      ),
      { ...DEFAULT_DISPLAY, grouping },
      [],
    );
    expect(view.groups.map(({ title }) => title)).toStrictEqual(titles);
  });

  it("is the user's day, wherever they are", () => {
    const ws = Behind.with("One");
    ws.run(new FocusActions(ws.context()).set([ws.task("One")], true));
    expect(ws.state.setting.get("focus")?.value).toContain('"2026-12-17"');
    expect(new ReadingContexts(ws.state).forQuery(ws.now).focus?.size).toBe(1);
  });
});

describe("a group folded at first", () => {
  it("opens, stays open, and folds again", () => {
    const ws = Behind.with("Bill yesterday", "Call today");
    const late = (): TaskGroup => Behind.group(ws, "upcoming", "overdue");
    expect(late().fold?.folded).toBe(true);
    ws.run(new FoldActions(ws.context()).foldGroup(late(), false));
    expect(late().fold?.folded).toBe(false);
    ws.run(new FoldActions(ws.context()).foldGroup(late(), true));
    expect(late().fold?.folded).toBe(true);
    expect(Behind.group(ws, "today", "overdue").fold?.folded).toBe(false);
  });
});

describe("planned time", () => {
  it.each([
    [45, "45m"],
    [60, "1h"],
    [1530, "25h 30m"],
  ])("says %i minutes as %s", (minutes, text) => {
    expect(FieldChoices.workText(minutes)).toBe(text);
  });
});
