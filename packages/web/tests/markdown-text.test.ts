/** @file Tests for telling Markdown from plain words. */

import { describe, expect, it } from "vitest";

import { mayHoldMarkdown, plainFirstLine } from "../src/workspace/index.js";

describe("mayHoldMarkdown", () => {
  it.each([
    "Some **bold** words",
    "a_b",
    "Milk\n- eggs",
    "# Plan",
    "1. First",
    "> Quoted",
    "see https://example.com",
    "[here](https://example.com)",
    "| a | b |",
    "above\n---\nbelow",
  ])("sees it in %j", (text) => {
    expect(mayHoldMarkdown(text)).toBe(true);
  });

  it.each(["", "Call Sam at 9, room 12.", "One\nTwo\n\nThree - four", "#5"])(
    "leaves %j as it is",
    (text) => {
      expect(mayHoldMarkdown(text)).toBe(false);
    },
  );
});

describe("plainFirstLine", () => {
  it.each([
    ["Plain words", "Plain words"],
    ["\n\n## The **big** plan\nmore", "The big plan"],
    ["- [x] Buy `milk` and _eggs_", "Buy milk and eggs"],
    ["> 1. see [the site](https://example.com)", "see the site"],
    ["2 * 3 * 4 and snake_case_name", "2 * 3 * 4 and snake_case_name"],
    ["---\nAfter a line", "After a line"],
    ["***", ""],
  ])("reads %j as %j", (text, line) => {
    expect(plainFirstLine(text)).toBe(line);
  });

  it.each(["[", "*a", "_a", "`", "\n", " "])(
    "takes no time over a long text of %j",
    (part) => {
      // Long enough that work growing with the square of it takes seconds,
      // with room for a slow machine.
      const text = part.repeat(64_000 / part.length);
      const begin = performance.now();
      plainFirstLine(text);
      mayHoldMarkdown(text);
      expect(performance.now() - begin).toBeLessThan(500);
    },
  );
});
