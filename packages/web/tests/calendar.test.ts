/** @file Tests for the calendar model: pages, lanes, the tray, and planning. */

import { Dates, type PlainDate } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  FocusActions,
  Arranger,
  DEFAULT_DISPLAY,
  TaskLineActions,
  CalendarPages,
  ReadingContexts,
  DateFormats,
  CalendarActions,
  ViewResolver,
  TaskLines,
  type CalendarDay,
  type CalendarTray,
  type ResolvedView,
  type ViewRef,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Fills a workspace, and reads its calendar. */
class Planned {
  static readonly thursday: PlainDate = { year: 2026, month: 12, day: 17 };
  static readonly inboxView: ViewRef = { kind: "builtin", id: "inbox" };

  /** A workspace whose Inbox holds tasks typed as lines. */
  static having(...lines: readonly string[]): Workspace {
    const ws = new Workspace(new Date(2026, 11, 17, 9));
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

  /** The Inbox on one day. */
  static dayOf(ws: Workspace, date: PlainDate = Planned.thursday): CalendarDay {
    const [day] = CalendarPages.days(Planned.#viewOf(ws), [date]);
    if (day === undefined) {
      throw new Error("No day");
    }
    return day;
  }

  /** Titles in a view's tray. */
  static trayOf(
    ws: Workspace,
    ref: ViewRef,
  ): Record<keyof CalendarTray, string[]> {
    const tray = CalendarPages.tray(
      Planned.#viewOf(ws, ref),
      ref,
      ws.state,
      new ReadingContexts(ws.state).localDate(ws.now),
    );
    return {
      overdue: tray.overdue.map((task) => task.title),
      undated: tray.undated.map((task) => task.title),
      focus: tray.focus.map((task) => task.title),
      dueNow: tray.dueNow.map((task) => task.title),
    };
  }

  /** A task's line as the panel shows it. */
  static lineOf(ws: Workspace, title: string): string {
    return new TaskLines(ws.state).of(
      ws.task(title),
      new ReadingContexts(ws.state).forLine(ws.now),
    );
  }

  /** A view of the workspace. */
  static #viewOf(
    ws: Workspace,
    ref: ViewRef = Planned.inboxView,
  ): ResolvedView {
    return new ViewResolver(ws.state).resolve(ref, ws.now);
  }
}

describe("calendar pages", () => {
  it.each([
    ["day", 1, "2026-12-17", "2026-12-17"],
    ["week", 7, "2026-12-14", "2026-12-20"],
    ["month", 35, "2026-11-30", "2027-01-03"],
  ] as const)("a %s shows %i days", (span, length, first, last) => {
    const dates = CalendarPages.dates(span, Planned.thursday, 1).map((date) =>
      Dates.format(date),
    );
    expect(dates).toHaveLength(length);
    expect([dates[0], dates.at(-1)]).toStrictEqual([first, last]);
  });

  it("starts weeks on Sunday where the month is written first", () => {
    const { weekStart } = DateFormats.textIn("month-first");
    expect(
      CalendarPages.dates("week", Planned.thursday, weekStart).map((date) =>
        Dates.format(date),
      )[0],
    ).toBe("2026-12-13");
    expect(DateFormats.textIn("day-first").weekStart).toBe(1);
  });

  it("shows six weeks when a month needs them", () => {
    expect(
      CalendarPages.dates("month", { year: 2026, month: 8, day: 31 }, 1),
    ).toHaveLength(42);
  });

  it.each([
    ["day", "2026-12-18"],
    ["week", "2026-12-24"],
    ["month", "2027-01-01"],
  ] as const)("turns a %s", (span, next) => {
    expect(Dates.format(CalendarPages.turn(span, Planned.thursday, 1))).toBe(
      next,
    );
  });

  it.each([
    ["day", "Dec 17, 2026"],
    ["week", "Dec 13 – Dec 19, 2026"],
    ["month", "Dec 2026"],
  ] as const)("names a %s", (span, title) => {
    expect(
      CalendarPages.title(
        span,
        Planned.thursday,
        DateFormats.textIn("month-first"),
      ),
    ).toBe(title);
  });
});

describe("a calendar day", () => {
  it("separates timed tasks from the rest of the day", () => {
    const day = Planned.dayOf(
      Planned.having("Bills today", "Call today 2pm for 45m", "Other"),
    );
    expect(day.allDay.map((task) => task.title)).toStrictEqual(["Bills"]);
    expect(day.blocks).toMatchObject([
      { task: { title: "Call" }, start: 840, end: 885, lane: 0, lanes: 1 },
    ]);
  });

  it("puts overlapping tasks side by side and reuses free lanes", () => {
    const { blocks } = Planned.dayOf(
      Planned.having(
        "A today 9am for 2h",
        "B today 9:30am for 30m",
        "C today 10am for 30m",
        "D today 11am",
      ),
    );
    expect(
      blocks.map(({ task, lane, lanes }) => [task.title, lane, lanes]),
    ).toStrictEqual([
      ["A", 0, 2],
      ["B", 1, 2],
      ["C", 1, 2],
      ["D", 0, 1],
    ]);
  });

  it("ends a late task at midnight", () => {
    const { blocks } = Planned.dayOf(
      Planned.having("Late today 11:30pm for 2h"),
    );
    expect(blocks[0]?.end).toBe(1440);
  });
});

describe("the tray", () => {
  it("holds a view's overdue and undated tasks", () => {
    const ws = Planned.having("Old 2026-12-10", "Now today", "Someday");
    expect(Planned.trayOf(ws, Planned.inboxView)).toMatchObject({
      overdue: ["Old"],
      undated: ["Someday"],
    });
  });

  it("places what has only a deadline on that day, and in Overdue once it is missed", () => {
    const ws = Planned.having("Taxes {today}", "Form {2026-12-15}", "Someday");
    expect(Planned.trayOf(ws, Planned.inboxView)).toMatchObject({
      overdue: ["Form"],
      undated: ["Someday"],
    });
    expect(Planned.dayOf(ws).allDay.map(({ title }) => title)).toStrictEqual([
      "Taxes",
    ]);
  });

  it("puts the most urgent first on Today", () => {
    const ws = Planned.having("Old dec 10 2026 p4", "Urgent dec 16 2026 p1");
    expect(
      Planned.trayOf(ws, { kind: "builtin", id: "today" }).overdue,
    ).toStrictEqual(["Urgent", "Old"]);
  });

  it.each([
    [false, ["Old", "Urgent"]],
    [true, ["Urgent", "Old"]],
  ])("follows a chosen sorting, turned around: %s", (descending, titles) => {
    const ws = Planned.having("Old dec 10 2026 p4", "Urgent dec 16 2026 p1");
    const ref = { kind: "builtin", id: "today" } as const;
    const today = new ReadingContexts(ws.state).localDate(ws.now);
    const view = new Arranger({ state: ws.state, today }).arrange(
      new ViewResolver(ws.state).resolve(ref, ws.now),
      { ...DEFAULT_DISPLAY, sorting: "smart", descending },
      [],
    );
    expect(
      CalendarPages.tray(view, ref, ws.state, today).overdue.map(
        (task) => task.title,
      ),
    ).toStrictEqual(titles);
  });

  it("holds what Today is about but is planned for another day", () => {
    const ws = Planned.having("Now today", "Taxes dec 20 {today}", "Idea");
    ws.run(new FocusActions(ws.context()).set([ws.task("Idea")], true));
    expect(Planned.trayOf(ws, { kind: "builtin", id: "today" })).toMatchObject({
      focus: ["Idea"],
      dueNow: ["Taxes"],
      undated: [],
    });
  });

  it("offers every undated task in Upcoming, which has none of its own", () => {
    const ws = Planned.having("Now today", "Someday");
    expect(
      Planned.trayOf(ws, { kind: "builtin", id: "upcoming" }).undated,
    ).toStrictEqual(["Someday"]);
  });
});

describe("planning", () => {
  it("sets a day and a time, and takes the time away again", () => {
    const ws = Planned.having("Call");
    ws.run(
      new CalendarActions(ws.context()).schedule(
        ws.task("Call"),
        "2026-12-18",
        630,
      ),
    );
    expect(ws.task("Call").due).toMatchObject({
      date: "2026-12-18",
      time: "10:30",
    });
    ws.run(
      new CalendarActions(ws.context()).schedule(
        ws.task("Call"),
        "2026-12-18",
        null,
      ),
    );
    expect(ws.task("Call").due?.time).toBeNull();
  });

  it("does nothing when the slot is the same", () => {
    const ws = Planned.having("Call today 9am");
    expect(
      new CalendarActions(ws.context()).schedule(
        ws.task("Call"),
        "2026-12-17",
        540,
      ),
    ).toStrictEqual([]);
  });

  it("keeps a repeat, and the task line shows the new time", () => {
    const ws = Planned.having("Call every day at 9am");
    ws.run(
      new CalendarActions(ws.context()).schedule(
        ws.task("Call"),
        "2026-12-18",
        600,
      ),
    );
    expect(ws.task("Call").due?.recurrence).not.toBeNull();
    expect(Planned.lineOf(ws, "Call")).toContain("10am");
  });

  it("changes the duration in steps, never below one", () => {
    const ws = Planned.having("Call today 9am");
    ws.run(new CalendarActions(ws.context()).resize(ws.task("Call"), 52));
    expect(ws.task("Call").durationMinutes).toBe(45);
    expect(
      new CalendarActions(ws.context()).resize(ws.task("Call"), 45),
    ).toStrictEqual([]);
    ws.run(new CalendarActions(ws.context()).resize(ws.task("Call"), -20));
    expect(ws.task("Call").durationMinutes).toBe(15);
  });

  it.each([
    [-40, 0],
    [607, 600],
    [608, 615],
    [1500, 1425],
  ])("snaps %i minutes to %i", (minutes, snapped) => {
    expect(CalendarPages.snap(minutes)).toBe(snapped);
  });
});
