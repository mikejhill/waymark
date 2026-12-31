/** @file Tests for the keys on the rows of the Manage page. */

import assert from "node:assert/strict";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { ManagedRows, type RowActions } from "../../src/ui/managed-rows.ts";
import type { ManagedPlace } from "../../src/workspace/index.ts";
import { ReactEvents } from "./react-events.ts";

/** Rows for three projects, and what they were asked for. */
class Rows {
  readonly actions = {
    toggle: vi.fn(),
    change: vi.fn(),
    askToDelete: vi.fn(),
    rename: vi.fn(),
    move: vi.fn(),
  } satisfies RowActions;
  chosen: readonly ManagedPlace[] = [];

  constructor() {
    document.body.innerHTML = ["a", "b", "c"]
      .map(
        (id) =>
          `<div class="manage-row" data-key="${id}"><a href="#${id}" id="${id}"></a><button id="box-${id}"></button></div>`,
      )
      .join("");
  }

  /** The place of a row. */
  static place(id: string, favorite = false): ManagedPlace {
    return {
      key: id,
      kind: "project",
      id,
      title: id,
      name: id,
      ref: { kind: "project", id },
      depth: 0,
      favorite,
      archived: false,
      editable: true,
      ends: true,
    };
  }

  /** Press a key on a part of a row; returns whether the key was for the list. */
  press(on: string, key: string, held: KeyboardEventInit = {}): boolean {
    const target = document.getElementById(on);
    const row = target?.parentElement;
    assert.ok(target !== null && row instanceof HTMLElement);
    const work = ManagedRows.keyWork(
      ReactEvents.press(target, row, { key, ...held }),
    );
    const place = Rows.place(row.dataset["key"] ?? "", on === "c");
    work?.({ row, place, chosen: this.chosen, actions: this.actions });
    return work !== undefined;
  }
}

describe("ManagedRows", () => {
  let rows: Rows;

  beforeEach(() => {
    rows = new Rows();
  });

  it.each([
    ["a", "ArrowDown", "b"],
    ["b", "ArrowDown", "c"],
    ["b", "ArrowUp", "a"],
    ["c", "ArrowDown", ""],
  ])("from %s, %s goes to '%s'", (from, key, to) => {
    rows.press(from, key);
    expect(document.activeElement?.id).toBe(to);
  });

  it("moves, selects, renames, and marks as a favorite", () => {
    rows.press("a", "ArrowDown", { ctrlKey: true });
    rows.press("b", "ArrowUp", { ctrlKey: true });
    rows.press("a", "x");
    rows.press("a", "F2");
    rows.press("a", "f");
    rows.press("c", "f");
    const { move, toggle, rename, change } = rows.actions;
    expect(move.mock.calls).toMatchObject([
      [{ id: "a" }, 1],
      [{ id: "b" }, -1],
    ]);
    expect(toggle).toHaveBeenCalledOnce();
    expect(rename).toHaveBeenCalledOnce();
    expect(change.mock.calls).toMatchObject([
      [[{ id: "a" }], "favorite"],
      [[{ id: "c" }], "unfavorite"],
    ]);
  });

  it("asks about what is selected, or else the row, before deleting", () => {
    rows.press("a", "Delete");
    rows.chosen = [Rows.place("b"), Rows.place("c")];
    rows.press("a", "Delete");
    expect(rows.actions.askToDelete.mock.calls).toMatchObject([
      [[{ id: "a" }]],
      [[{ id: "b" }, { id: "c" }]],
    ]);
    expect(rows.actions.change).not.toHaveBeenCalled();
  });

  it("leaves Space to a row's buttons, and shortcuts to the browser", () => {
    expect(rows.press("box-a", " ")).toBe(false);
    expect(rows.press("a", "f", { altKey: true })).toBe(false);
    expect(rows.press("a", "q")).toBe(false);
  });

  it("opens the menu of a row", () => {
    const asked = vi.fn();
    const link = ManagedRows.linkOf("b");
    link?.addEventListener("contextmenu", asked);
    rows.press("b", ".");
    ManagedRows.openMenuOf(
      link?.parentElement ?? null,
      new DOMRect(10, 20, 30, 40),
    );
    expect(asked.mock.calls).toMatchObject([
      [{ clientX: 0, clientY: 0 }],
      [{ clientX: 40, clientY: 60 }],
    ]);
    expect(ManagedRows.linkOf("gone")).toBeNull();
  });
});
