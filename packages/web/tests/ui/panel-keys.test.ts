/** @file Tests for the keys in an open task's details. */

import assert from "node:assert/strict";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { PanelKeys } from "../../src/ui/panel-keys.ts";
import { ReactEvents } from "./react-events.ts";

/** The details of an open task, with a description, a date, a file, and a sub-task. */
class Panel {
  readonly toList = vi.fn();
  readonly #panel: HTMLElement;

  constructor() {
    document.body.innerHTML = `
      <aside class="panel" tabindex="-1">
        <div data-stop tabindex="-1" id="notes"><textarea id="box"></textarea></div>
        <p id="between" tabindex="-1"></p>
        <div class="prop-value"><button class="value" id="due"></button></div>
        <div class="prop-value"><div class="menu"><button id="labels"></button>
          <div class="menu-card"><button id="choice"></button><input id="find"></div></div></div>
        <div data-stop tabindex="-1" id="comment"><button class="edit" id="edit"></button></div>
        <input type="checkbox" id="check">
        <button class="add-button" id="add"></button>
      </aside>`;
    const panel = document.querySelector<HTMLElement>(".panel");
    assert.ok(panel !== null);
    this.#panel = panel;
  }

  /** The element with an id. */
  static at(id: string): HTMLElement {
    const found = document.getElementById(id);
    assert.ok(found !== null);
    return found;
  }

  /** Press a key where the focus is put; returns the id of what then has it. */
  press(id: string, key: string, init: KeyboardEventInit = {}): string {
    const at = Panel.at(id);
    at.focus();
    PanelKeys.handle(
      ReactEvents.press(at, this.#panel, { key, ...init }),
      this.toList,
    );
    return Panel.focused();
  }

  /** The id of what has the focus. */
  static focused(): string {
    return document.activeElement?.id ?? "";
  }
}

describe("PanelKeys", () => {
  let panel: Panel;

  beforeEach(() => {
    vi.useFakeTimers();
    panel = new Panel();
  });

  it("goes in at the first field, when there is one", () => {
    expect(PanelKeys.enter()).toBe(true);
    expect(Panel.focused()).toBe("notes");
    document.body.replaceChildren();
    expect(PanelKeys.enter()).toBe(false);
  });

  it.each([
    ["notes", "ArrowDown", "due"],
    ["due", "ArrowDown", "labels"],
    ["labels", "ArrowUp", "due"],
    ["notes", "k", "notes"],
    ["add", "ArrowDown", "add"],
    // From between two fields.
    ["between", "ArrowDown", "due"],
    ["between", "ArrowUp", "notes"],
    ["check", "ArrowDown", "add"],
    ["check", "ArrowUp", "comment"],
  ])("from %s, %s goes to %s", (from, key, to) => {
    expect(panel.press(from, key)).toBe(to);
  });

  it("edits what is around a field with Enter", () => {
    const edit = vi.fn();
    Panel.at("edit").addEventListener("click", edit);
    expect(panel.press("notes", "Enter")).toBe("box");
    panel.press("comment", "Enter");
    expect(edit).toHaveBeenCalledOnce();
  });

  it("leaves other keys, and those of an open menu or a shortcut, alone", () => {
    expect(panel.press("due", "x")).toBe("due");
    expect(panel.press("due", "Enter")).toBe("due");
    expect(panel.press("choice", "ArrowDown")).toBe("choice");
    expect(panel.press("due", "ArrowDown", { ctrlKey: true })).toBe("due");
    expect(panel.press("due", "ArrowDown", { isComposing: true })).toBe("due");
  });

  it("gives the keys back to the list with Escape", () => {
    panel.press("due", "Escape");
    expect(panel.toList).toHaveBeenCalledOnce();
  });

  it("goes from a box to the field around it with Escape or Enter", () => {
    expect(panel.press("box", "Escape")).toBe("");
    vi.runAllTimers();
    expect(Panel.focused()).toBe("notes");
    panel.press("box", "Enter");
    Panel.at("box").blur();
    vi.runAllTimers();
    expect(Panel.focused()).toBe("notes");
    expect(panel.toList).not.toHaveBeenCalled();
  });

  it("stays in a box that types on, or whose list of names Escape closed", () => {
    expect(panel.press("box", "a")).toBe("box");
    const box = Panel.at("box");
    const event = ReactEvents.press(box, box, { key: "Escape" });
    event.preventDefault();
    PanelKeys.handle(event, panel.toList);
    vi.runAllTimers();
    expect(Panel.focused()).toBe("box");
  });

  it("goes to the button of a menu whose card had the box", () => {
    panel.press("find", "Escape");
    Panel.at("find").remove();
    vi.runAllTimers();
    expect(Panel.focused()).toBe("labels");
  });

  it("goes to the add button once the box is gone", () => {
    panel.press("box", "Escape");
    Panel.at("notes").remove();
    vi.runAllTimers();
    expect(Panel.focused()).toBe("add");
  });

  it("does not take the focus from where it went", () => {
    panel.press("box", "Escape");
    Panel.at("due").focus();
    vi.runAllTimers();
    expect(Panel.focused()).toBe("due");
  });
});
