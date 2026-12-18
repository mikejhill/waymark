/** @file Tests for date labels, task lines, routes, and the keyboard map. */

import { describe, expect, it } from "vitest";

import { plainDate } from "@waymark/core";

import {
  actionFor,
  addProject,
  addTask,
  dateLabel,
  dateTone,
  dayHeading,
  dueLabel,
  hashOf,
  lineContextFor,
  quoteName,
  taskLineOf,
  viewOf,
  type ViewRef,
} from "../src/workspace/index.js";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.js";

const TODAY = plainDate(2026, 12, 17);

describe("date labels", () => {
  it.each([
    [plainDate(2026, 12, 17), "Today", "today"],
    [plainDate(2026, 12, 18), "Tomorrow", "soon"],
    [plainDate(2026, 12, 16), "Yesterday", "overdue"],
    [plainDate(2026, 12, 21), "Monday", "soon"],
    [plainDate(2027, 1, 2), "Jan 2 2027", "later"],
    [plainDate(2026, 12, 30), "Dec 30", "later"],
  ])("labels %j as %s with tone %s", (date, label, tone) => {
    expect(dateLabel(date, TODAY)).toBe(label);
    expect(dateTone(date, TODAY)).toBe(tone);
  });

  it("adds the time and a repeat marker to due labels", () => {
    const due = {
      date: "2026-12-18",
      time: "09:00",
      recurrence: null,
      text: "tomorrow 9am",
    };
    expect(dueLabel(due, TODAY)).toEqual({
      text: "Tomorrow 9am",
      tone: "soon",
      recurring: false,
    });
  });

  it("titles days in Upcoming", () => {
    expect(dayHeading(TODAY, TODAY)).toBe("Today · Thursday 17 Dec");
    expect(dayHeading(plainDate(2026, 12, 21), TODAY)).toBe("Monday 21 Dec");
  });
});

describe("taskLineOf", () => {
  it("writes a task back as a line that parses to the same task (P8)", () => {
    const ws = new Workspace();
    ws.run(addProject(ws.context(), "Home", null));
    ws.run(
      addTask(
        ws.context(),
        ws.draft("Pay rent tomorrow 9am #Home @bills p1"),
        NO_DEFAULTS,
      ),
    );
    const line = taskLineOf(
      ws.task("Pay rent"),
      ws.state,
      lineContextFor(ws.state, ws.now),
    );
    const again = ws.draft(line);
    expect(again).toMatchObject({
      title: "Pay rent",
      projectName: "Home",
      labels: ["bills"],
      priority: 1,
    });
    expect(again.due?.date).toBe("2026-12-18");
  });

  it("leaves the Inbox out of the line", () => {
    const ws = new Workspace();
    ws.run(addTask(ws.context(), ws.draft("Buy milk"), NO_DEFAULTS));
    expect(
      taskLineOf(
        ws.task("Buy milk"),
        ws.state,
        lineContextFor(ws.state, ws.now),
      ),
    ).toBe("Buy milk");
  });
});

describe("routes", () => {
  it.each<ViewRef>([
    { kind: "builtin", id: "inbox" },
    { kind: "builtin", id: "today" },
    { kind: "builtin", id: "upcoming" },
    { kind: "project", id: "p1" },
    { kind: "label", name: "to do" },
    { kind: "saved", id: "v1" },
    { kind: "query", query: "today & #Work/Later" },
    { kind: "trash" },
    { kind: "completed" },
  ])("round-trips %j through the URL hash", (ref) => {
    expect(viewOf(hashOf(ref))).toEqual(ref);
  });

  it("falls back to Today for unknown hashes", () => {
    expect(viewOf("#/nowhere")).toEqual({ kind: "builtin", id: "today" });
    expect(viewOf("")).toEqual({ kind: "builtin", id: "today" });
  });

  it("quotes names that need it", () => {
    expect(quoteName("Work")).toBe("Work");
    expect(quoteName("to do")).toBe('"to do"');
  });
});

describe("actionFor", () => {
  const press = (
    key: string,
    ctrl = false,
    alt = false,
  ): { key: string; ctrl: boolean; alt: boolean } => ({ key, ctrl, alt });

  it("maps single keys, Ctrl shortcuts, and g sequences", () => {
    expect(actionFor(press("n"), false)).toBe("addTask");
    expect(actionFor(press("ArrowDown"), false)).toBe("next");
    expect(actionFor(press("K", true), false)).toBe("palette");
    expect(actionFor(press("t"), true)).toBe("goToday");
    expect(actionFor(press("x"), true)).toBeNull();
  });

  it("ignores Alt combinations, unknown keys, and other Ctrl keys", () => {
    expect(actionFor(press("n", false, true), false)).toBeNull();
    expect(actionFor(press("y"), false)).toBeNull();
    expect(actionFor(press("s", true), false)).toBeNull();
  });
});
