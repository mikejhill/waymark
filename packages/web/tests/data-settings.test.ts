/** @file Tests for the words in the Your Data dialog. */

import { describe, expect, it } from "vitest";

import { DataText } from "../src/ui/data-text.ts";

describe("what an import added", () => {
  it("always names tasks and projects", () => {
    expect(
      DataText.summary({
        tasks: 1,
        projects: 0,
        comments: 0,
        files: 0,
        skipped: 0,
        unread: [],
      }),
    ).toBe("Added 1 task and 0 projects");
  });

  it("names comments and files when there are any", () => {
    expect(
      DataText.summary({
        tasks: 12,
        projects: 1,
        comments: 2,
        files: 1,
        skipped: 2,
        unread: [],
      }),
    ).toBe("Added 12 tasks, 1 project, 2 comments, and 1 file");
  });

  it("names each file it could not read, and counts what it left out", () => {
    const added = { tasks: 0, projects: 0, comments: 0, files: 0 };
    expect(
      DataText.leftOut({ ...added, skipped: 0, unread: [] }),
    ).toStrictEqual([]);
    expect(
      DataText.leftOut({
        ...added,
        skipped: 1,
        unread: [{ name: "a.csv", reason: "No columns" }],
      }),
    ).toStrictEqual([
      "a.csv: No columns",
      "1 line or item that held no task, or belonged to nothing in the file",
    ]);
  });
});

describe("sizes", () => {
  it.each([
    [10, "1 KB"],
    [200_000, "195 KB"],
    [5_000_000, "4.8 MB"],
  ])("show %d bytes as %s", (bytes, text) => {
    expect(DataText.size(bytes)).toBe(text);
  });
});
