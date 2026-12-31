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
  TaskLines,
  SettingActions,
  TaskActions,
  TaskLineActions,
  ViewResolver,
  type BulkResult,
  type DateChange,
  type DisplayOptions,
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

  /** A view in one of the groupings of the Display menu. */
  static arranged(
    ws: Workspace,
    id: "today" | "upcoming",
    grouping: DisplayOptions["grouping"],
  ): ResolvedView {
    return new Arranger({
      state: ws.state,
      today: new ReadingContexts(ws.state).localDate(ws.now),
    }).arrange(
      new ViewResolver(ws.state).resolve({ kind: "builtin", id }, ws.now),
      { ...DEFAULT_DISPLAY, grouping },
      [],
    );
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
    expect(label).toBe(
      "Rescheduled 1 task; left 2 whose deadline or repeat ends first",
    );
    expect(ws.task("Fine").due?.date).toBe("2026-12-18");
    expect(ws.task("Missed").due?.date).toBe("2026-12-16");
    expect(ws.task("Tight").due?.date).toBe("2026-12-16");
  });

  it("leaves a repeat that ends before the day", () => {
    const ws = Behind.with(
      "Fine yesterday",
      "Ends every day from dec 10 2026 until dec 16 2026",
    );
    const before = ws.task("Ends").due;
    const [ends] = [ws.task("Ends")];
    expect(
      Behind.apply(
        ws,
        new OverdueActions(ws.context()).reschedule(Behind.tasks(ws), TOMORROW),
      ),
    ).toBe("Rescheduled 1 task; left 1 whose deadline or repeat ends first");
    expect(ws.task("Ends").due).toStrictEqual(before);
    expect(
      Behind.apply(ws, new OverdueActions(ws.context()).plan(ends, TOMORROW)),
    ).toBe("The repeat would end before the date of 1 task.");
  });

  it("keeps the repeat of what it moved when the time is edited as text", () => {
    const ws = Behind.with(
      "Bill every monday 9am starting dec 7 2026 until dec 18 2026",
    );
    Behind.apply(
      ws,
      new OverdueActions(ws.context()).reschedule(Behind.tasks(ws), TOMORROW),
    );
    const { due } = ws.task("Bill");
    const line = new TaskLines(ws.state).of(
      ws.task("Bill"),
      new ReadingContexts(ws.state).forLine(ws.now),
    );
    expect(line).toBe(
      "Bill every mon at 9am starting dec 7 2026 due dec 18 2026 until dec 18 2026",
    );
    expect(ws.draft(line.replace("9am", "10am")).due).toMatchObject({
      date: "2026-12-18",
      time: "10:00",
      recurrence: due?.recurrence,
    });
  });

  it("keeps the time and repeat of one task, unless others are typed", () => {
    const plan = (phrase: string): Task => {
      const ws = Behind.with("Water every day 9am");
      const { due } = ws.draft(`x ${phrase}`);
      assert.ok(due !== null, `${phrase} is no date`);
      Behind.apply(
        ws,
        new OverdueActions(ws.context()).plan(ws.task("Water"), {
          kind: "due",
          due,
        }),
      );
      return ws.task("Water");
    };
    expect(plan("tomorrow").due).toMatchObject({
      date: "2026-12-18",
      time: "09:00",
      recurrence: { frequency: "day" },
    });
    expect(plan("tomorrow 3pm").due?.time).toBe("15:00");
    expect(plan("every week").due?.recurrence?.frequency).toBe("week");
  });

  it("finds what is late in any grouping, but for the focus of the day", () => {
    const ws = Behind.with("Late yesterday", "Chosen yesterday", "Now today");
    ws.run(new FocusActions(ws.context()).set([ws.task("Chosen")], true));
    for (const grouping of ["default", "none", "priority"] as const) {
      const late = OverdueLists.in(
        Behind.arranged(ws, "today", grouping),
        ws.state,
        { year: 2026, month: 12, day: 17 },
      );
      expect(late.map(({ title }) => title)).toStrictEqual(["Late"]);
    }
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
    ).toBe("Its deadline or repeat ends first. Use One by One.");
    expect(
      Behind.apply(ws, actions.reschedule(Behind.tasks(ws), TOMORROW)),
    ).toBe("Their deadlines or repeats end first. Use One by One.");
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
    const view = Behind.arranged(ws, "today", grouping);
    expect(view.groups.map(({ title }) => title)).toStrictEqual(titles);
  });

  it("ends at midnight where the account is, and not where the device is", () => {
    // Half past eleven in the evening of the 17th in Honolulu, and half an hour later.
    const evening = new Workspace(new Date("2026-12-18T09:30:00.000Z"));
    evening.run(
      new SettingActions(evening.context()).set("timeZone", "Pacific/Honolulu"),
    );
    evening.run(
      new TaskLineActions(evening.context()).add(
        evening.draft("One today p1"),
        Workspaces.noDefaults,
      ),
    );
    expect(evening.task("One").due?.date).toBe("2026-12-17");
    expect(Behind.suggested(evening)).toStrictEqual(["One"]);
    evening.run(
      new FocusActions(evening.context()).set([evening.task("One")], true),
    );
    expect(evening.state.setting.get("focus")?.value).toContain('"2026-12-17"');
    const night = new Date("2026-12-18T10:30:00.000Z");
    const focus = (now: Date): number | undefined =>
      new ReadingContexts(evening.state).forQuery(now).focus?.size;
    expect([focus(evening.now), focus(night)]).toStrictEqual([1, 0]);
    const keys = new ViewResolver(evening.state)
      .resolve({ kind: "builtin", id: "today" }, night)
      .groups.map(({ key }) => key);
    expect(keys).toStrictEqual(["overdue", "today"]);
  });

  it("says so when more is chosen than one day can hold", () => {
    const ws = Behind.with("One");
    const many = Array.from({ length: 400 }, (_, at) => ({
      ...ws.task("One"),
      id: `task-with-a-long-id-${String(at)}`,
    }));
    expect(new BulkActions(ws.context()).toggleFocus(many)).toStrictEqual({
      ok: false,
      error: "That is too much to focus on in one day.",
    });
  });

  it("can hold what was given to someone else", () => {
    const ws = Workspaces.team();
    const titles = (): string[] =>
      Behind.view(ws, "today").groups.flatMap(({ nodes }) =>
        nodes.map(({ task }) => task.title),
      );
    expect(titles()).not.toContain("Pack");
    ws.run(new FocusActions(ws.context()).set([ws.task("Pack")], true));
    expect(titles()).toContain("Pack");
  });

  it("lets go of what is dropped on a project, its own too", () => {
    const ws = Behind.with("One today");
    ws.run(new FocusActions(ws.context()).set([ws.task("One")], true));
    const view = Behind.arranged(ws, "today", "project");
    const [focus] = view.groups;
    assert.ok(focus !== undefined, "Nothing is in focus");
    ws.run(
      new DropActions(ws.context()).one(
        ws.task("One"),
        focus,
        {
          ...focus,
          key: "inbox",
          drop: { kind: "project", projectId: ws.projectId("Inbox") },
        },
        null,
      ),
    );
    expect(new FocusActions(ws.context()).holds([ws.task("One")])).toBe(false);
  });
});

describe("other groupings", () => {
  it("keep a missed deadline in Overdue when Today is grouped by date", () => {
    const ws = Behind.with("Form tomorrow {yesterday}");
    const titles = (id: "today" | "upcoming"): (string | null)[] =>
      Behind.arranged(ws, id, "date").groups.map(({ title }) => title);
    expect(titles("today")).toStrictEqual(["Overdue"]);
    expect(titles("upcoming")).toStrictEqual(["Tomorrow · Fri, Dec 18"]);
  });

  it("keep Overdue folded at first in Upcoming", () => {
    const ws = Behind.with("Bill yesterday");
    const late = (id: "today" | "upcoming"): boolean | undefined =>
      Behind.arranged(ws, id, "date").groups[0]?.foldedAtFirst;
    expect([late("upcoming"), late("today")]).toStrictEqual([true, undefined]);
  });

  it.each(["date", "none"] as const)(
    "keep the day order of Upcoming when it is grouped by %s",
    (grouping) => {
      const ws = Behind.with(
        "Near dec 16 2026",
        "Far {dec 1 2026}",
        "Ahead dec 29 2026",
        "Soon {dec 20 2026}",
      );
      expect(
        Behind.arranged(ws, "upcoming", grouping).groups.flatMap(({ nodes }) =>
          nodes.map(({ task }) => task.title),
        ),
      ).toStrictEqual(["Far", "Near", "Soon", "Ahead"]);
    },
  );

  it("put the longest late first in Upcoming, by date or deadline", () => {
    const ws = Behind.with(
      "Near dec 16 2026",
      "Far {dec 1 2026}",
      "Middle p1 {dec 7 2026}",
    );
    expect(
      Behind.group(ws, "upcoming", "overdue").nodes.map(
        ({ task }) => task.title,
      ),
    ).toStrictEqual(["Far", "Middle", "Near"]);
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
