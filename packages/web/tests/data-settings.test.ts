/** @file Tests for the words in the Your Data dialog. */

import { describe, expect, it } from "vitest";

import { sizeText, summaryText } from "../src/ui/data-settings.js";

describe("what an import added", () => {
  it("always names tasks and projects", () => {
    expect(
      summaryText({ tasks: 1, projects: 0, comments: 0, files: 0, skipped: 0 }),
    ).toBe("Added 1 task and 0 projects");
  });

  it("names comments and files when there are any", () => {
    expect(
      summaryText({
        tasks: 12,
        projects: 1,
        comments: 2,
        files: 1,
        skipped: 2,
      }),
    ).toBe(
      "Added 12 tasks, 1 project, 2 comments, and 1 file. 2 lines could not be read",
    );
  });
});

describe("sizes", () => {
  it.each([
    [10, "1 KB"],
    [200_000, "195 KB"],
    [5_000_000, "4.8 MB"],
  ])("show %d bytes as %s", (bytes, text) => {
    expect(sizeText(bytes)).toBe(text);
  });
});
