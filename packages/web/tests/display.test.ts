/** @file Tests for task lines, routes, and the keyboard map. */

import { describe, expect, it } from "vitest";

import {
  actionFor,
  ProjectActions,
  TaskLineActions,
  hashOf,
  ReadingContexts,
  quoteName,
  taskLineOf,
  viewOf,
  type ViewRef,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

describe("taskLineOf", () => {
  it("writes a task back as a line that parses to the same task (P8)", () => {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Pay rent tomorrow 9am #Home @bills p1"),
        NO_DEFAULTS,
      ),
    );
    const line = taskLineOf(
      ws.task("Pay rent"),
      ws.state,
      new ReadingContexts(ws.state).forLine(ws.now),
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
    ws.run(
      new TaskLineActions(ws.context()).add(ws.draft("Buy milk"), NO_DEFAULTS),
    );
    expect(
      taskLineOf(
        ws.task("Buy milk"),
        ws.state,
        new ReadingContexts(ws.state).forLine(ws.now),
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
    expect(viewOf(hashOf(ref))).toStrictEqual(ref);
  });

  it("falls back to Today for unknown hashes", () => {
    expect(viewOf("#/nowhere")).toStrictEqual({ kind: "builtin", id: "today" });
    expect(viewOf("")).toStrictEqual({ kind: "builtin", id: "today" });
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
    expect(actionFor(press("d"), false)).toBe("due");
    expect(actionFor(press("D"), false)).toBe("deadline");
  });

  it("ignores Alt combinations, unknown keys, and other Ctrl keys", () => {
    expect(actionFor(press("n", false, true), false)).toBeNull();
    expect(actionFor(press("y"), false)).toBeNull();
    expect(actionFor(press("s", true), false)).toBeNull();
  });
});
