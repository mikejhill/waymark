/** @file Tests for small reads of the workspace: counts on rows, field tips, preferences, and people. */

import type { Command } from "@waymark/sync";
import { describe, expect, it } from "vitest";

import {
  CommentActions,
  EntityActions,
  FieldTips,
  HistoryText,
  Preferences,
  SettingActions,
  Tallies,
  TaskActions,
  TaskLineActions,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

describe("Tallies", () => {
  it("counts sub-tasks and comments that were not deleted", () => {
    const ws = new Workspace();
    const add = (line: string, parentId: string | null): readonly Command[] =>
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
          { parentId },
        ),
      );
    add("Trip", null);
    const { id } = ws.task("Trip");
    for (const title of ["Pack", "Book", "Shop"]) {
      add(title, id);
    }
    ws.run(new TaskActions(ws.context()).toggleComplete(ws.task("Pack")));
    ws.run(new EntityActions(ws.context()).trash("task", ws.task("Shop").id));
    ws.run(
      new CommentActions(ws.context()).add({ kind: "task", id }, "Soon", []),
    );
    const tallies = new Tallies(ws.state);
    expect(tallies.subTaskCount(id)).toStrictEqual({ all: 2, done: 1 });
    expect(tallies.commentCount(id)).toBe(1);
    // Counted once, then read again.
    expect(tallies.subTaskCount(ws.task("Book").id)).toStrictEqual({
      all: 0,
      done: 0,
    });
    expect(tallies.commentCount("gone")).toBe(0);
  });
});

describe("FieldTips", () => {
  it("say what a field is for, then its key or what to type", () => {
    expect(FieldTips.of("reminders")).toBe("When to remind you. Key: R");
    expect(FieldTips.typingTip("reminders")).toBe(
      "When to remind you. Type: !30m or !fri 9am",
    );
    expect(FieldTips.typingExample("reminders")).toBe("!30m");
  });
});

describe("Preferences", () => {
  it("has a value for everything until it is chosen", () => {
    const { state } = new Workspace();
    const preferences = new Preferences(state);
    expect(preferences.homeView()).toBe("#/today");
    expect(preferences.motion()).toBe("on");
    expect(preferences.swipes()).toStrictEqual({
      right: "schedule",
      left: "focus",
    });
    expect(preferences.suggestsFocus()).toBe(false);
  });

  it("reads what was chosen, unless it means nothing here", () => {
    const ws = new Workspace();
    for (const [key, value] of [
      ["homeView", "#/inbox"],
      ["motion", "fast"],
      ["swipeRight", "select"],
      ["swipeLeft", "sing"],
      ["focusOffer", "on"],
    ] as const) {
      ws.run(new SettingActions(ws.context()).set(key, value));
    }
    const preferences = new Preferences(ws.state);
    expect(preferences.homeView()).toBe("#/inbox");
    expect(preferences.motion()).toBe("fast");
    expect(preferences.swipes()).toStrictEqual({
      right: "select",
      left: "focus",
    });
    expect(preferences.suggestsFocus()).toBe(true);
  });
});

describe("HistoryText.peopleIn", () => {
  it("names everyone something is shared with, once each", () => {
    const { state } = Workspaces.team();
    const names = HistoryText.peopleIn(state, { id: "zoe", name: "Zoe" }).map(
      ({ name }) => name,
    );
    expect(names).toContain("Zoe");
    expect(names).toStrictEqual([...new Set(names)].toSorted());
  });
});
