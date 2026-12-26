/** @file Tests for the names offered while a task line is typed. */

import { describe, expect, it } from "vitest";

import {
  offsetsAfterEdit,
  parseTaskLine,
  suggestionsAt,
  withSuggestion,
} from "../../src/index.ts";
import { lineContext } from "../context.ts";

const context = lineContext({
  projects: ["Inbox", "Home", "Home Improvement", "Work", "Homework"],
  sections: new Map([
    ["", ["Later"]],
    ["home", ["Garden", "Supplies"]],
  ]),
  people: new Map([["home", ["Ana", "me"]]]),
  labels: ["bills", "billing", "errand", "late bills"],
});

/** What is offered with the caret at the end of a line. */
const offered = (line: string): ReturnType<typeof suggestionsAt> =>
  suggestionsAt(line, line.length, context);

describe("suggestionsAt", () => {
  it("offers nothing outside a name", () => {
    expect(offered("")).toBeNull();
    expect(offered("Buy milk")).toBeNull();
    expect(offered("half a 3/4 inch pipe")).toBeNull();
    expect(offered("write to ana@example.com")).toBeNull();
    expect(suggestionsAt("Buy #Home", 4, context)).toBeNull();
  });

  it("offers every project right after the sign", () => {
    expect(offered("Buy milk #")).toMatchObject({
      kind: "project",
      start: 9,
      names: ["Home", "Home Improvement", "Homework", "Inbox", "Work"],
      create: null,
      eager: true,
    });
  });

  it("puts names that start with the text before names that contain it", () => {
    expect(offered("#work")?.names).toStrictEqual(["Work", "Homework"]);
    expect(offered("#imp")?.names).toStrictEqual(["Home Improvement"]);
  });

  it("leaves Enter alone once the name is complete", () => {
    expect(offered("Buy paint #home")).toMatchObject({
      names: ["Home", "Home Improvement", "Homework"],
      create: null,
      eager: false,
    });
  });

  it("keeps offering a name with spaces while it still fits", () => {
    expect(offered("Paint #Home Im")?.names).toStrictEqual([
      "Home Improvement",
    ]);
    expect(offered("Paint #Home tomorrow")).toBeNull();
  });

  it("offers to create a project that does not exist", () => {
    expect(offered("Order seeds #Greenhouse")).toMatchObject({
      names: [],
      create: "Greenhouse",
      eager: true,
    });
    expect(offered("Order #Wor")).toMatchObject({
      names: ["Work", "Homework"],
      create: "Wor",
    });
  });

  it("takes a new name of several words, but not the date after it", () => {
    expect(offered("Order #Green House")).toMatchObject({
      create: "Green House",
      eager: false,
    });
    expect(offered("Order #Greenhouse tomorrow")).toBeNull();
    expect(offered("Order #Greenhouse p1")).toBeNull();
    expect(offered("Fix #a b c d e f and so on")).toBeNull();
  });

  it("does not take a number after # for a project on Enter", () => {
    expect(offered("Review issue #42")).toMatchObject({
      create: "42",
      eager: false,
    });
  });

  it("offers labels, and a new one without taking Enter", () => {
    expect(offered("Pay rent @bil")).toMatchObject({
      kind: "label",
      names: ["billing", "bills", "late bills"],
      create: "bil",
      eager: true,
    });
    expect(offered("Pay rent @new")).toMatchObject({
      names: [],
      create: "new",
      eager: false,
    });
    expect(offered("Pay rent @bills ")).toBeNull();
  });

  it("does not take a name that only contains the text on Enter", () => {
    expect(offered("Pay @ills")).toMatchObject({
      names: ["bills", "late bills"],
      create: "ills",
      eager: false,
    });
  });

  it("offers the sections and people of the project in the line", () => {
    expect(offered("Buy #Home /")?.names).toStrictEqual(["Garden", "Supplies"]);
    expect(offered("Buy /")?.names).toStrictEqual(["Later"]);
    expect(offered("Buy #Home +a")?.names).toStrictEqual(["Ana"]);
    expect(offered("Buy +a")).toBeNull();
  });

  it("offers to make a section that the project does not have", () => {
    expect(offered("Buy #Home /Shed")).toMatchObject({
      kind: "section",
      names: [],
      create: "Shed",
      eager: true,
    });
    expect(offered("Buy #Home /garden")?.create ?? null).toBeNull();
    // What follows the name is not part of it.
    expect(offered("Buy #Home /Shed tomorrow")).toBeNull();
    expect(offered("Split it 1 /2")?.eager).toBe(false);
  });

  it("does not take a slash in a project's name for a section", () => {
    const line = "Write #Design /QA";
    const named = { ...context, projects: ["Design", "Design /QA"] };
    expect(suggestionsAt(line, line.length, named)).toBeNull();
  });

  it("does not offer a label longer than labels can be", () => {
    expect(offered(`Test @${"x".repeat(60)}`)).not.toBeNull();
    expect(offered(`Test @${"x".repeat(61)}`)).toBeNull();
  });

  it("stays away from a part that was turned back into text", () => {
    expect(
      suggestionsAt("Buy #Ho", 7, { ...context, disabled: [4] }),
    ).toBeNull();
  });
});

describe("after a name that was filled in", () => {
  const named = { ...context, projects: ["Home", "Home Improvement"] };

  it("offers no longer name for what the title begins with", () => {
    const filled = { ...named, written: [0] };
    expect(suggestionsAt("#Home Im", 8, named)?.names).toStrictEqual([
      "Home Improvement",
    ]);
    expect(suggestionsAt("#Home Im", 8, filled)).toBeNull();
    expect(suggestionsAt("#Home ", 6, filled)).toBeNull();
    expect(suggestionsAt("#Home ", 5, filled)?.names).toContain("Home");
  });
});

describe("withSuggestion", () => {
  /** Pick a name with the caret at `|`. */
  const pick = (marked: string, name: string): string => {
    const caret = marked.indexOf("|");
    const line = marked.replaceAll("|", "");
    const suggestions = suggestionsAt(line, caret, context);
    if (suggestions === null) {
      return "nothing offered";
    }
    const next = withSuggestion(line, suggestions, name);
    return `${next.line.slice(0, next.caret)}|${next.line.slice(next.caret)}`;
  };

  it("replaces what was typed and leaves the caret after it", () => {
    expect(pick("Buy #ho|", "Home")).toBe("Buy #Home |");
    expect(pick("Buy #ho| tomorrow", "Home")).toBe("Buy #Home |tomorrow");
  });

  it("replaces the whole word the caret is inside", () => {
    expect(pick("Buy #Ho|rk tomorrow", "Home")).toBe("Buy #Home |tomorrow");
  });

  it("replaces all of a name of several words, and stops at a comma", () => {
    expect(pick("File #Home Im|provement tomorrow", "Home Improvement")).toBe(
      "File #Home Improvement |tomorrow",
    );
    expect(pick("File #Alpha,Beta|", "Alpha,Beta")).toBe("File #Alpha,Beta |");
  });

  it("does not let the words after it make a longer name", () => {
    const next = pick("Plan #Ho| Improvement meeting", "Home");
    expect(next).toBe("Plan #Home \\|Improvement meeting");
    expect(parseTaskLine(next.replaceAll("|", ""), context)).toMatchObject({
      projectName: "Home",
      title: "Plan Improvement meeting",
    });
  });

  it("stops before a name that starts right after the caret", () => {
    expect(pick("Buy #New |#Work p1 tomorrow", "New")).toBe(
      "Buy #New |p1 tomorrow",
    );
  });

  it("takes the place of the project the line already had", () => {
    expect(pick("Pack today #Work p1 #Inb|", "Inbox")).toBe(
      "Pack today p1 #Inbox |",
    );
    expect(pick("Pack #Inb| #Work p1", "Inbox")).toBe("Pack #Inbox |p1");
    expect(pick("Pay @bills @err|", "errand")).toBe("Pay @bills @errand |");
  });

  it("keeps details that were turned back into text as text", () => {
    const line = "Buy #Wo #Home tomorrow";
    const disabled = [line.indexOf("tomorrow")];
    const suggestions = suggestionsAt(line, 7, { ...context, disabled });
    expect(suggestions).not.toBeNull();
    const next =
      suggestions && withSuggestion(line, suggestions, "Work", disabled);
    expect(next?.line).toBe("Buy #Work tomorrow");
    expect(next?.disabled).toStrictEqual([next?.line.indexOf("tomorrow")]);
  });
});

describe("offsetsAfterEdit", () => {
  it("moves offsets along with the text, and drops the ones typed over", () => {
    expect(offsetsAfterEdit("a tomorrow", "ab tomorrow", 2, [2])).toStrictEqual(
      [3],
    );
    expect(
      offsetsAfterEdit("a tomorrow", "a tomorrow b", 12, [2]),
    ).toStrictEqual([2]);
    expect(offsetsAfterEdit("a friday p1", "a p1", 2, [2, 9])).toStrictEqual([
      2,
    ]);
    expect(offsetsAfterEdit("a tomorrow", "", 0, [2])).toStrictEqual([]);
  });

  it("goes by the caret where the texts could mean two edits", () => {
    expect(
      offsetsAfterEdit("Doctor #Work", "Doctor #Home #Work", 13, [7]),
    ).toStrictEqual([13]);
  });

  it("compares the texts when the caret is somewhere else", () => {
    expect(offsetsAfterEdit("a friday", "ab c friday", 0, [2])).toStrictEqual([
      5,
    ]);
  });
});
