/** @file Tests for the keys that change text: in a box of Markdown, and in a list written as text. */

import assert from "node:assert/strict";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { EditedLines } from "../../src/ui/edited-lines.ts";
import { MarkdownKeys } from "../../src/ui/markdown-keys.ts";
import type { TextChange } from "../../src/workspace/index.ts";
import { ReactEvents } from "./react-events.ts";

/** A box of text, where `|` marks the ends of what is selected. */
class Box {
  readonly area = document.createElement("textarea");

  constructor(marked: string) {
    const start = marked.indexOf("|");
    const end = marked.lastIndexOf("|");
    document.body.append(this.area);
    this.area.value = marked.replaceAll("|", "");
    this.area.setSelectionRange(start, end === start ? start : end - 1);
  }

  /** The text with its selection marked. */
  get marked(): string {
    const { value, selectionStart: start, selectionEnd: end } = this.area;
    return start === end
      ? `${value.slice(0, start)}|${value.slice(start)}`
      : `${value.slice(0, start)}|${value.slice(start, end)}|${value.slice(end)}`;
  }

  /** Press a key that moves lines. */
  line(key: string, held: KeyboardEventInit = {}): string {
    EditedLines.handle(
      ReactEvents.press(this.area, this.area, { key, ...held }),
      (text) => {
        this.area.value = text;
      },
    );
    return this.marked;
  }

  /** The change that a key makes to Markdown. */
  change(key: string, held: KeyboardEventInit = {}): TextChange | null {
    return MarkdownKeys.changeFor(
      ReactEvents.press(this.area, this.area, { key, ...held }),
    );
  }
}

describe("EditedLines", () => {
  beforeEach(() => {
    vi.stubGlobal("requestAnimationFrame", (draw: () => void) => {
      draw();
    });
  });

  it.each([
    ["one level in", "One\nT|wo", { key: "Tab" }, "One\n  T|wo"],
    [
      "one level out",
      "One\n  T|wo",
      { key: "Tab", shiftKey: true },
      "One\nT|wo",
    ],
    [
      "not out of the first level",
      "O|ne",
      { key: "Tab", shiftKey: true },
      "O|ne",
    ],
    [
      "out with the caret before the words",
      "|  One",
      { key: "Tab", shiftKey: true },
      "|One",
    ],
    [
      "out with the caret between the spaces",
      "One\n | Two\nSix",
      { key: "Tab", shiftKey: true },
      "One\n|Two\nSix",
    ],
    [
      "out where some are out already",
      "  O|ne\nTwo\n  S|ix",
      { key: "Tab", shiftKey: true },
      "O|ne\nTwo\nS|ix",
    ],
    [
      "out without the one that the selection ends in front of",
      "P\n|  A\n|  B",
      { key: "Tab", shiftKey: true },
      "P\n|A\n|  B",
    ],
    [
      "in without the one that the selection ends in front of",
      "|A\n|B",
      { key: "Tab" },
      "  |A\n|B",
    ],
    [
      "up without the one that the selection ends in front of",
      "P\n|A\n|B",
      { key: "ArrowUp", altKey: true },
      "|A\n|P\nB",
    ],
    ["in under an empty first line", "|\nOne", { key: "Tab" }, "  |\nOne"],
    ["all in", "|One\nTwo|", { key: "Tab" }, "  |One\n  Two|"],
    ["up", "One\nT|wo", { key: "ArrowUp", altKey: true }, "T|wo\nOne"],
    [
      "not above the top",
      "O|ne\nTwo",
      { key: "ArrowUp", altKey: true },
      "O|ne\nTwo",
    ],
    [
      "down",
      "O|ne\nTwo\nSix",
      { key: "ArrowDown", altKey: true },
      "Two\nO|ne\nSix",
    ],
    [
      "down to the end",
      "O|ne\nTwo",
      { key: "ArrowDown", altKey: true },
      "Two\nO|ne",
    ],
    [
      "not below it",
      "One\nT|wo",
      { key: "ArrowDown", altKey: true },
      "One\nT|wo",
    ],
  ])("moves lines %s", (_what, from, press, to) => {
    expect(new Box(from).line(press.key, press)).toBe(to);
  });

  it("leaves other keys alone", () => {
    expect(new Box("One\nT|wo").line("ArrowUp")).toBe("One\nT|wo");
  });

  it("says what is wrong with a text without its changes", () => {
    expect(EditedLines.problemsOf("One\n  Two")).toStrictEqual({
      edits: [],
      problems: [],
    });
  });
});

describe("MarkdownKeys", () => {
  it.each([
    ["b", "say |it| now", "say **|it|** now"],
    ["i", "say |it| now", "say *|it|* now"],
  ])("Ctrl %s marks words", (key, from, to) => {
    const box = new Box(from);
    const change = box.change(key, { ctrlKey: true });
    expect(change).not.toBeNull();
    MarkdownKeys.make(
      box.area,
      change ?? { from: 0, to: 0, words: "", start: 0, end: 0 },
    );
    expect(box.marked).toBe(to);
  });

  it("goes on with a list on Enter, and indents it with Tab", () => {
    const box = new Box("- One|");
    expect(box.change("Enter")?.words).toBe("\n- ");
    expect(box.change("Tab")).not.toBeNull();
    expect(box.change("Enter", { shiftKey: true })).toBeNull();
  });

  it.each([
    ["Tab outside of a list", "words|", "Tab", {}],
    ["a letter", "words|", "b", {}],
    ["a letter with Alt", "words|", "b", { ctrlKey: true, altKey: true }],
    ["another letter with Ctrl", "words|", "q", { ctrlKey: true }],
  ])("leaves %s alone", (_what, text, key, held) => {
    expect(new Box(text).change(key, held)).toBeNull();
  });

  it("has the browser type a change where it can, for its undo", () => {
    const type = vi.spyOn(document, "execCommand").mockReturnValue(true);
    const { area } = new Box("One|");
    MarkdownKeys.make(area, { from: 0, to: 3, words: "", start: 0, end: 0 });
    MarkdownKeys.make(area, { from: 0, to: 0, words: "x", start: 1, end: 1 });
    expect(type.mock.calls).toStrictEqual([
      ["delete", false, ""],
      ["insertText", false, "x"],
    ]);
  });

  it.each([
    ["Bold", "say **|it|** now"],
    ["Italic", "say *|it|* now"],
    ["List", "|- say it now|"],
    ["Numbered List", "|1. say it now|"],
    ["Checklist", "|- [ ] say it now|"],
    ["Link", "say [it](|https://|) now"],
  ])("has a tool, %s, that makes %s", (tool, to) => {
    const box = new Box("say |it| now");
    const found = MarkdownKeys.tools.find(({ name }) => name === tool);
    assert.ok(found !== undefined);
    MarkdownKeys.make(box.area, found.edit(MarkdownKeys.selectionIn(box.area)));
    expect(box.marked).toBe(to);
  });
});

describe("MarkdownKeys with Caps Lock", () => {
  it("makes words bold and italic all the same, but not with Shift", () => {
    const box = new Box("|word|");
    for (const key of ["b", "B"]) {
      expect(box.change(key, { ctrlKey: true })?.words).toBe("**word**");
    }
    expect(box.change("I", { ctrlKey: true })?.words).toBe("*word*");
    expect(box.change("B", { ctrlKey: true, shiftKey: true })).toBeNull();
  });
});
