/** @file Tests for task lines, routes, and the keyboard map. */

import { describe, expect, it, vi } from "vitest";

import {
  RedoKey,
  Shortcuts,
  ProjectActions,
  TaskLineActions,
  Routes,
  ReadingContexts,
  Views,
  TaskLines,
  type ViewRef,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

describe("taskLineOf", () => {
  it("writes a task back as a line that parses to the same task (P8)", () => {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Pay rent tomorrow 9am #Home @bills p1"),
        Workspaces.noDefaults,
      ),
    );
    const line = new TaskLines(ws.state).of(
      ws.task("Pay rent"),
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
      new TaskLineActions(ws.context()).add(
        ws.draft("Buy milk"),
        Workspaces.noDefaults,
      ),
    );
    expect(
      new TaskLines(ws.state).of(
        ws.task("Buy milk"),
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
    expect(Routes.viewOf(Routes.hashOf(ref))).toStrictEqual(ref);
  });

  it("falls back to Today for unknown hashes", () => {
    expect(Routes.viewOf("#/nowhere")).toStrictEqual({
      kind: "builtin",
      id: "today",
    });
    expect(Routes.viewOf("")).toStrictEqual({ kind: "builtin", id: "today" });
  });

  it("quotes names that need it", () => {
    expect(Views.quoteName("Work")).toBe("Work");
    expect(Views.quoteName("to do")).toBe('"to do"');
  });
});

describe("actionFor", () => {
  const press = (
    key: string,
    ctrl = false,
    alt = false,
  ): { key: string; ctrl: boolean; alt: boolean } => ({ key, ctrl, alt });

  it("maps single keys, Ctrl shortcuts, and g sequences", () => {
    expect(Shortcuts.actionFor(press("q"), false)).toBe("addTask");
    expect(Shortcuts.actionFor(press("Q"), false)).toBe("addSubTask");
    expect(Shortcuts.actionFor(press("n"), false)).toBe("addBelow");
    expect(Shortcuts.actionFor(press("ArrowDown"), false)).toBe("next");
    expect(Shortcuts.actionFor(press("K", true), false)).toBe("palette");
    expect(Shortcuts.actionFor(press("z", true), false)).toBe("undo");
    expect(Shortcuts.actionFor(press("t"), true)).toBe("goToday");
    expect(Shortcuts.actionFor(press("x"), true)).toBeNull();
    expect(Shortcuts.actionFor(press("d"), false)).toBe("due");
    expect(Shortcuts.actionFor(press("D"), false)).toBe("deadline");
  });

  it.each([
    ["Win32", "y", "Ctrl Y"],
    ["Linux x86_64", "y", "Ctrl Y"],
    ["MacIntel", "Z", "Cmd Shift Z"],
    ["iPad", "Z", "Cmd Shift Z"],
  ])("redoes on %s with %s alone", (platform, key, label) => {
    vi.stubGlobal("navigator", { platform });
    const other = key === "y" ? "Z" : "y";
    expect(Shortcuts.actionFor(press(key, true), false)).toBe("redo");
    expect(Shortcuts.actionFor(press(other, true), false)).toBeNull();
    expect(Shortcuts.actionFor(press("z", true), false)).toBe("undo");
    expect(RedoKey.label()).toBe(label);
    vi.unstubAllGlobals();
  });

  it("gives every action one key, but for searching while typing", () => {
    const signs = [
      ...Array.from(
        "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890.,/?+-",
      ),
      ...["Enter", "Escape", "Delete", "Backspace", "Tab", " ", "ContextMenu"],
      ...["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "F2", "Insert"],
    ];
    const keysOf = new Map<string, string[]>();
    const note = (action: string | null, key: string): void => {
      if (action !== null) {
        keysOf.set(action, [...(keysOf.get(action) ?? []), key]);
      }
    };
    for (const key of signs) {
      note(Shortcuts.actionFor(press(key), false), key);
      note(Shortcuts.actionFor(press(key), true), `g ${key}`);
      // A letter with Ctrl is the same with Shift, as Caps Lock is no other key.
      if (key.length > 1 || key === key.toLowerCase()) {
        note(Shortcuts.actionFor(press(key, true), false), `Ctrl ${key}`);
      }
    }
    // Search has a second one, since "/" is a letter like any other while typing.
    expect([...keysOf].filter(([, keys]) => keys.length > 1)).toStrictEqual([
      ["palette", ["Ctrl k", "/"]],
    ]);
  });

  it("ignores Alt combinations, unknown keys, and other Ctrl keys", () => {
    expect(Shortcuts.actionFor(press("q", false, true), false)).toBeNull();
    expect(Shortcuts.actionFor(press("y"), false)).toBeNull();
    expect(Shortcuts.actionFor(press("s", true), false)).toBeNull();
  });
});
