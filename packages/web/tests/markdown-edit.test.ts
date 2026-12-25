/** @file Tests for what the keys do to Markdown as it is written. */

import { describe, expect, it } from "vitest";

import {
  addressIn,
  boxCount,
  continueList,
  indentList,
  linkTo,
  tickBox,
  toggleList,
  toggleMark,
  type Selection,
  type TextChange,
} from "../src/workspace/index.js";

/** A text whose selection is between two bars, or whose caret is at one. */
function at(marked: string): Selection {
  const [before = "", chosen = "", after] = marked.split("|");
  const start = before.length;
  return {
    text: `${before}${chosen}${after ?? ""}`,
    start,
    end: after === undefined ? start : start + chosen.length,
  };
}

/** The text after a change, marked the same way. */
function after({ text }: Selection, change: TextChange | null): string | null {
  if (change === null) {
    return null;
  }
  const next = `${text.slice(0, change.from)}${change.words}${text.slice(change.to)}`;
  return change.start === change.end
    ? `${next.slice(0, change.start)}|${next.slice(change.start)}`
    : `${next.slice(0, change.start)}|${next.slice(change.start, change.end)}|${next.slice(change.end)}`;
}

/** The text after a change to a marked one. */
function done(
  marked: string,
  change: (selection: Selection) => TextChange | null,
): string | null {
  const selection = at(marked);
  return after(selection, change(selection));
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
    expect(done(before, continueList)).toBe(expected);
  });

  it.each([
    ["- milk\n- |", "- milk\n|"],
    ["- milk\n  - |", "- milk\n- |"],
    ["- [ ] |", "|"],
  ])("ends the list, or goes one level out, at %j", (before, expected) => {
    expect(done(before, continueList)).toBe(expected);
  });

  it.each(["milk|", "|- milk", "- |mi|lk", "-milk|", "**bold** text|"])(
    "leaves Enter alone at %j",
    (before) => {
      expect(done(before, continueList)).toBeNull();
    },
  );
});

describe("indentList", () => {
  it("moves the lines that are selected, and no other", () => {
    const before = "- a\n|- b\n- c\n|- d";
    expect(done(before, (each) => indentList(each, false))).toBe(
      "- a\n|  - b\n  - c|\n- d",
    );
  });

  it("moves a line back out, as far as it goes", () => {
    expect(done("  - b|", (each) => indentList(each, true))).toBe("- b|");
    expect(done("- b|", (each) => indentList(each, true))).toBe("- b|");
  });
});

describe("toggleList", () => {
  it("makes a list of lines, another kind of it, and lines again", () => {
    expect(done("|a\nb|", (each) => toggleList(each, "numbers"))).toBe(
      "|1. a\n2. b|",
    );
    expect(done("|1. a\n2. b|", (each) => toggleList(each, "checks"))).toBe(
      "|- [ ] a\n- [ ] b|",
    );
    expect(done("- [ ] a|", (each) => toggleList(each, "checks"))).toBe("a|");
  });

  it("leaves a ticked box ticked when other lines get one", () => {
    expect(done("|- [x] a\nb|", (each) => toggleList(each, "checks"))).toBe(
      "|- [x] a\n- [ ] b|",
    );
  });

  it("does not count the line that a selection ends in front of", () => {
    expect(done("|- a\n|b", (each) => toggleList(each, "bullets"))).toBe(
      "|a|\nb",
    );
  });
});

describe("toggleMark", () => {
  it("puts marks around words, and takes them away", () => {
    expect(done("a |b| c", (each) => toggleMark(each, "**"))).toBe(
      "a **|b|** c",
    );
    expect(done("a **|b|** c", (each) => toggleMark(each, "**"))).toBe(
      "a |b| c",
    );
  });

  it("makes bold words italic too, rather than half as bold", () => {
    expect(done("**|b|**", (each) => toggleMark(each, "*"))).toBe("***|b|***");
    expect(done("***|b|***", (each) => toggleMark(each, "*"))).toBe("**|b|**");
  });
});

describe("linkTo", () => {
  it("makes words lead to a pasted address", () => {
    const address = addressIn(" https://example.com/a?b=c ");
    expect(done("see |this|", (each) => linkTo(each, address))).toBe(
      "see [this](https://example.com/a?b=c)|",
    );
  });

  it("selects the place for an address there is not yet", () => {
    expect(done("|this|", (each) => linkTo(each, null))).toBe(
      "[this](|https://|)",
    );
  });

  it("takes nothing else for an address", () => {
    expect(addressIn("two words")).toBeNull();
    expect(addressIn("javascript:alert(1)")).toBeNull();
    expect(addressIn("https://a.example and more")).toBeNull();
  });
});

describe("tickBox", () => {
  const text = "- [ ] a\n```\n- [ ] code\n```\n  1. [x] b\n[ ] not one";

  it("counts only the boxes of lists, outside code", () => {
    expect(boxCount(text)).toBe(2);
  });

  it("ticks one box and clears another", () => {
    expect(tickBox(tickBox(text, 0), 1)).toBe(
      "- [x] a\n```\n- [ ] code\n```\n  1. [ ] b\n[ ] not one",
    );
  });

  it("leaves the text when there is no such box", () => {
    expect(tickBox(text, 7)).toBe(text);
  });
});
