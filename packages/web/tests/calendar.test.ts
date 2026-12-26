/** @file Tests for the calendar model: pages, lanes, the tray, and planning. */

import { Dates, type PlainDate } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  TaskLineActions,
  calendarDates,
  calendarDays,
  calendarTray,
  ReadingContexts,
  dateTextIn,
  pageTitle,
  resize,
  resolveView,
  schedule,
  snapMinutes,
  taskLineOf,
  turnPage,
  type CalendarDay,
  type CalendarTray,
  type ResolvedView,
  type ViewRef,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

const THURSDAY: PlainDate = { year: 2026, month: 12, day: 17 };
const INBOX_VIEW: ViewRef = { kind: "builtin", id: "inbox" };

/** A workspace whose Inbox holds tasks typed as lines. */
function having(...lines: readonly string[]): Workspace {
  const ws = new Workspace(new Date(2026, 11, 17, 9));
  for (const line of lines) {
    ws.run(new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS));
  }
  return ws;
}

/** A view of the workspace. */
function viewOf(ws: Workspace, ref: ViewRef = INBOX_VIEW): ResolvedView {
  return resolveView(ws.state, ref, ws.now);
}

/** The Inbox on one day. */
function dayOf(ws: Workspace, date: PlainDate = THURSDAY): CalendarDay {
  const [day] = calendarDays(viewOf(ws), [date]);
  if (day === undefined) {
    throw new Error("No day");
  }
  return day;
}

/** Titles in a view's tray. */
function trayOf(
  ws: Workspace,
  ref: ViewRef,
): Record<keyof CalendarTray, string[]> {
  const tray = calendarTray(
    viewOf(ws, ref),
    ref,
    ws.state,
    new ReadingContexts(ws.state).localDate(ws.now),
  );
  return {
    overdue: tray.overdue.map((task) => task.title),
    undated: tray.undated.map((task) => task.title),
  };
}

/** A task's line as the panel shows it. */
function lineOf(ws: Workspace, title: string): string {
  return taskLineOf(
    ws.task(title),
    ws.state,
    new ReadingContexts(ws.state).forLine(ws.now),
  );
}

describe("calendar pages", () => {
  it.each([
    ["day", 1, "2026-12-17", "2026-12-17"],
    ["week", 7, "2026-12-14", "2026-12-20"],
    ["month", 35, "2026-11-30", "2027-01-03"],
  ] as const)("a %s shows %i days", (span, length, first, last) => {
    const dates = calendarDates(span, THURSDAY, 1).map((date) =>
      Dates.format(date),
    );
    expect(dates).toHaveLength(length);
    expect([dates[0], dates.at(-1)]).toStrictEqual([first, last]);
  });

  it("starts weeks on Sunday where the month is written first", () => {
    const { weekStart } = dateTextIn("month-first");
    expect(
      calendarDates("week", THURSDAY, weekStart).map((date) =>
        Dates.format(date),
      )[0],
    ).toBe("2026-12-13");
    expect(dateTextIn("day-first").weekStart).toBe(1);
  });

  it("shows six weeks when a month needs them", () => {
    expect(
      calendarDates("month", { year: 2026, month: 8, day: 31 }, 1),
    ).toHaveLength(42);
  });

  it.each([
    ["day", "2026-12-18"],
    ["week", "2026-12-24"],
    ["month", "2027-01-01"],
  ] as const)("turns a %s", (span, next) => {
    expect(Dates.format(turnPage(span, THURSDAY, 1))).toBe(next);
  });

  it.each([
    ["day", "Dec 17, 2026"],
    ["week", "Dec 13 – Dec 19, 2026"],
    ["month", "Dec 2026"],
  ] as const)("names a %s", (span, title) => {
    expect(pageTitle(span, THURSDAY, dateTextIn("month-first"))).toBe(title);
  });
});

describe("a calendar day", () => {
  it("separates timed tasks from the rest of the day", () => {
    const day = dayOf(having("Bills today", "Call today 2pm for 45m", "Other"));
    expect(day.allDay.map((task) => task.title)).toStrictEqual(["Bills"]);
    expect(day.blocks).toMatchObject([
      { task: { title: "Call" }, start: 840, end: 885, lane: 0, lanes: 1 },
    ]);
  });

  it("puts overlapping tasks side by side and reuses free lanes", () => {
    const { blocks } = dayOf(
      having(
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
    const { blocks } = dayOf(having("Late today 11:30pm for 2h"));
    expect(blocks[0]?.end).toBe(1440);
  });
});

describe("the tray", () => {
  it("holds a view's overdue and undated tasks", () => {
    const ws = having("Old 2026-12-10", "Now today", "Someday");
    expect(trayOf(ws, INBOX_VIEW)).toStrictEqual({
      overdue: ["Old"],
      undated: ["Someday"],
    });
  });

  it("offers every undated task in Upcoming, which has none of its own", () => {
    const ws = having("Now today", "Someday");
    expect(
      trayOf(ws, { kind: "builtin", id: "upcoming" }).undated,
    ).toStrictEqual(["Someday"]);
  });
});

describe("planning", () => {
  it("sets a day and a time, and takes the time away again", () => {
    const ws = having("Call");
    ws.run(schedule(ws.context(), ws.task("Call"), "2026-12-18", 630));
    expect(ws.task("Call").due).toMatchObject({
      date: "2026-12-18",
      time: "10:30",
    });
    ws.run(schedule(ws.context(), ws.task("Call"), "2026-12-18", null));
    expect(ws.task("Call").due?.time).toBeNull();
  });

  it("does nothing when the slot is the same", () => {
    const ws = having("Call today 9am");
    expect(
      schedule(ws.context(), ws.task("Call"), "2026-12-17", 540),
    ).toStrictEqual([]);
  });

  it("keeps a repeat, and the task line shows the new time", () => {
    const ws = having("Call every day at 9am");
    ws.run(schedule(ws.context(), ws.task("Call"), "2026-12-18", 600));
    expect(ws.task("Call").due?.recurrence).not.toBeNull();
    expect(lineOf(ws, "Call")).toContain("10am");
  });

  it("changes the duration in steps, never below one", () => {
    const ws = having("Call today 9am");
    ws.run(resize(ws.context(), ws.task("Call"), 52));
    expect(ws.task("Call").durationMinutes).toBe(45);
    expect(resize(ws.context(), ws.task("Call"), 45)).toStrictEqual([]);
    ws.run(resize(ws.context(), ws.task("Call"), -20));
    expect(ws.task("Call").durationMinutes).toBe(15);
  });

  it.each([
    [-40, 0],
    [607, 600],
    [608, 615],
    [1500, 1425],
  ])("snaps %i minutes to %i", (minutes, snapped) => {
    expect(snapMinutes(minutes)).toBe(snapped);
  });
});
