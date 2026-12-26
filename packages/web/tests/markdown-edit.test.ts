/** @file Tests for what the keys do to Markdown as it is written. */

import { describe, expect, it } from "vitest";

import {
  MarkdownMarks,
  MarkdownLists,
  type Selection,
  type TextChange,
} from "../src/workspace/index.ts";

/** Reads and writes a text with | where the selection is. */
class Marked {
  /** The text after a change to a marked one. */
  static done(
    marked: string,
    change: (selection: Selection) => TextChange | null,
  ): string | null {
    const selection = Marked.#at(marked);
    return Marked.#after(selection, change(selection));
  }

  /** A text whose selection is between two bars, or whose caret is at one. */
  static #at(marked: string): Selection {
    const [before = "", chosen = "", after] = marked.split("|");
    const start = before.length;
    return {
      text: `${before}${chosen}${after ?? ""}`,
      start,
      end: after === undefined ? start : start + chosen.length,
    };
  }

  /** The text after a change, marked the same way. */
  static #after({ text }: Selection, change: TextChange | null): string | null {
    if (change === null) {
      return null;
    }
    const next = `${text.slice(0, change.from)}${change.words}${text.slice(change.to)}`;
    return change.start === change.end
      ? `${next.slice(0, change.start)}|${next.slice(change.start)}`
      : `${next.slice(0, change.start)}|${next.slice(change.start, change.end)}|${next.slice(change.end)}`;
  }
}

describe("continueList", () => {
  it.each([
    ["- milk|", "- milk\n- |"],
    ["* milk|", "* milk\n* |"],
    ["  - oat| milk", "  - oat\n  - | milk"],
    ["9. nine|", "9. nine\n10. |"],
    ["- [x] done|", "- [x] done\n- [ ] |"],
    ["> said|", "> said\n> |"],
  ])("goes on from %j", (before, expected) => {
    expect(
      Marked.done(before, (selection) => MarkdownLists.next(selection)),
    ).toBe(expected);
  });

  it.each([
    ["- milk\n- |", "- milk\n|"],
    ["- milk\n  - |", "- milk\n- |"],
    ["- [ ] |", "|"],
  ])("ends the list, or goes one level out, at %j", (before, expected) => {
    expect(
      Marked.done(before, (selection) => MarkdownLists.next(selection)),
    ).toBe(expected);
  });

  it.each(["milk|", "|- milk", "- |mi|lk", "-milk|", "**bold** text|"])(
    "leaves Enter alone at %j",
    (before) => {
      expect(
        Marked.done(before, (selection) => MarkdownLists.next(selection)),
      ).toBeNull();
    },
  );
});

describe("indentList", () => {
  it("moves the lines that are selected, and no other", () => {
    const before = "- a\n|- b\n- c\n|- d";
    expect(
      Marked.done(before, (each) => MarkdownLists.indent(each, false)),
    ).toBe("- a\n|  - b\n  - c|\n- d");
  });

  it("moves a line back out, as far as it goes", () => {
    expect(
      Marked.done("  - b|", (each) => MarkdownLists.indent(each, true)),
    ).toBe("- b|");
    expect(
      Marked.done("- b|", (each) => MarkdownLists.indent(each, true)),
    ).toBe("- b|");
  });
});

describe("toggleList", () => {
  it("makes a list of lines, another kind of it, and lines again", () => {
    expect(
      Marked.done("|a\nb|", (each) => MarkdownLists.toggle(each, "numbers")),
    ).toBe("|1. a\n2. b|");
    expect(
      Marked.done("|1. a\n2. b|", (each) =>
        MarkdownLists.toggle(each, "checks"),
      ),
    ).toBe("|- [ ] a\n- [ ] b|");
    expect(
      Marked.done("- [ ] a|", (each) => MarkdownLists.toggle(each, "checks")),
    ).toBe("a|");
  });

  it("leaves a ticked box ticked when other lines get one", () => {
    expect(
      Marked.done("|- [x] a\nb|", (each) =>
        MarkdownLists.toggle(each, "checks"),
      ),
    ).toBe("|- [x] a\n- [ ] b|");
  });

  it("does not count the line that a selection ends in front of", () => {
    expect(
      Marked.done("|- a\n|b", (each) => MarkdownLists.toggle(each, "bullets")),
    ).toBe("|a|\nb");
  });
});

describe("toggleMark", () => {
  it("puts marks around words, and takes them away", () => {
    expect(
      Marked.done("a |b| c", (each) => MarkdownMarks.toggle(each, "**")),
    ).toBe("a **|b|** c");
    expect(
      Marked.done("a **|b|** c", (each) => MarkdownMarks.toggle(each, "**")),
    ).toBe("a |b| c");
  });

  it("makes bold words italic too, rather than half as bold", () => {
    expect(
      Marked.done("**|b|**", (each) => MarkdownMarks.toggle(each, "*")),
    ).toBe("***|b|***");
    expect(
      Marked.done("***|b|***", (each) => MarkdownMarks.toggle(each, "*")),
    ).toBe("**|b|**");
  });
});

describe("linkTo", () => {
  it("makes words lead to a pasted address", () => {
    const address = MarkdownMarks.addressIn(" https://example.com/a?b=c ");
    expect(
      Marked.done("see |this|", (each) => MarkdownMarks.linkTo(each, address)),
    ).toBe("see [this](https://example.com/a?b=c)|");
  });

  it("selects the place for an address there is not yet", () => {
    expect(
      Marked.done("|this|", (each) => MarkdownMarks.linkTo(each, null)),
    ).toBe("[this](|https://|)");
  });

  it("takes nothing else for an address", () => {
    expect(MarkdownMarks.addressIn("two words")).toBeNull();
    expect(MarkdownMarks.addressIn("javascript:alert(1)")).toBeNull();
    expect(MarkdownMarks.addressIn("https://a.example and more")).toBeNull();
  });
});

describe("tickBox", () => {
  const text = "- [ ] a\n```\n- [ ] code\n```\n  1. [x] b\n[ ] not one";

  it("counts only the boxes of lists, outside code", () => {
    expect(MarkdownLists.boxCount(text)).toBe(2);
  });

  it("ticks one box and clears another", () => {
    expect(MarkdownLists.tickBox(MarkdownLists.tickBox(text, 0), 1)).toBe(
      "- [x] a\n```\n- [ ] code\n```\n  1. [ ] b\n[ ] not one",
    );
  });

  it("leaves the text when there is no such box", () => {
    expect(MarkdownLists.tickBox(text, 7)).toBe(text);
  });
});
