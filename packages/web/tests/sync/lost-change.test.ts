/** @file Tests for what is said of changes that could not be kept, and for taking back the last one. */

import { CommandError, Undoing, type Command } from "@waymark/sync";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LostChanges } from "../../src/sync/lost-change.ts";
import { BrowserTimers } from "../../src/sync/retry-timer.ts";
import { UndoStack } from "../../src/sync/undo-stack.ts";
import {
  TaskLineActions,
  TaskActions,
  EntityActions,
} from "../../src/workspace/index.ts";
import { Workspaces, Workspace } from "../workspace-fixtures.ts";

describe("LostChanges", () => {
  let ws: Workspace;

  /** The words said of the only command that something makes. */
  const wordsOf = (commands: readonly Command[]): readonly string[] =>
    commands.map((command) => LostChanges.of(ws.state, command, "No").text);

  beforeEach(() => {
    ws = new Workspace();
  });

  it("gives back the words of what was added, changed, or named", () => {
    const added = ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft("Sweep"),
        Workspaces.noDefaults,
      ),
    );
    const task = ws.task("Sweep");
    const change = new TaskActions(ws.context());
    expect(wordsOf(added)).toStrictEqual(["Sweep"]);
    expect(
      wordsOf(change.update(task, { description: "All of it" })),
    ).toStrictEqual(["All of it"]);
    expect(wordsOf(change.update(task, { priority: 1 }))).toStrictEqual([
      "Sweep",
    ]);
    expect(wordsOf(change.toggleComplete(task))).toStrictEqual(["Sweep"]);
    expect(
      wordsOf(new EntityActions(ws.context()).trash("task", task.id)),
    ).toStrictEqual(["Sweep"]);
  });

  it("says nothing of what is not known here", () => {
    const at = ws.now.toISOString();
    const react = {
      id: "c",
      at,
      type: "react",
      commentId: "gone",
      userId: "ann",
      emoji: "👍",
      on: true,
    } as const;
    expect(wordsOf([react])).toStrictEqual([""]);
  });

  it("finds the words in a command that cannot be read", () => {
    const words = (target: unknown): string =>
      LostChanges.unreadable({ id: "c", target }, "Old").text;
    expect(words({ value: { title: "A", body: "B", name: "" } })).toBe("A\nB");
    expect(words({ changes: { name: "C" } })).toBe("C");
    expect(words(undefined)).toBe("");
  });
});

describe("UndoStack", () => {
  const { state, now } = new Workspace();
  const made = { now, newId: () => "u" };
  let stack: UndoStack;

  beforeEach(() => {
    stack = new UndoStack();
    stack.push("Added", []);
  });

  it("says why a change cannot be taken back", () => {
    vi.spyOn(Undoing, "commandsFor").mockImplementation(() => {
      throw new CommandError("invalid", "It is gone.");
    });
    expect(stack.takeBack(state, made, vi.fn())).toStrictEqual({
      kind: "failed",
      label: "Added",
      reason: "It is gone.",
    });
    expect(stack.label).toBeNull();
  });

  it("passes on an error of its own", () => {
    vi.spyOn(Undoing, "commandsFor").mockImplementation(() => {
      throw new TypeError("bug");
    });
    expect(() => stack.takeBack(state, made, vi.fn())).toThrow("bug");
  });

  it("says when what it would do was refused", () => {
    vi.spyOn(Undoing, "commandsFor").mockReturnValue([
      { id: "c", at: "", type: "delete", kind: "task", entityId: "t" },
    ]);
    expect(
      stack.takeBack(state, made, () => ({ ok: false, error: "No" })),
    ).toStrictEqual({ kind: "failed", label: "Added", reason: "No" });
  });
});

describe("BrowserTimers", () => {
  it("calls later, unless it is told not to", () => {
    vi.useFakeTimers();
    const timers = new BrowserTimers();
    const call = vi.fn();
    timers.setTimeout(call, 10);
    timers.clearTimeout(timers.setTimeout(call, 10));
    vi.runAllTimers();
    vi.useRealTimers();
    expect(call).toHaveBeenCalledOnce();
  });
});
