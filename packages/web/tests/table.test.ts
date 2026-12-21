/** @file Tests for the table layout's columns. */

import { describe, expect, it } from "vitest";

import { COLUMNS } from "@waymark/core";

import {
  addProject,
  addSection,
  addTask,
  cellText,
  columnSort,
  DEFAULT_DISPLAY,
  localDate,
  nextSort,
  toggleColumn,
} from "../src/workspace/index.js";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.js";

/** Every cell of the only task typed as a line. */
function cells(line: string): string[] {
  const ws = new Workspace();
  ws.run(addProject(ws.context(), "Home", null));
  ws.run(addSection(ws.context(), ws.projectId("Home"), "Errands"));
  ws.run(addTask(ws.context(), ws.draft(line), NO_DEFAULTS));
  const task = ws.task("Call");
  return COLUMNS.map((column) =>
    cellText(column, task, ws.state, localDate(ws.state, ws.now)),
  );
}

describe("table cells", () => {
  it("say what each column holds", () => {
    expect(
      cells("Call tomorrow 9am {next fri} p1 for 45m #Home /Errands @a @b"),
    ).toEqual([
      "Tomorrow 9am",
      "Dec 25",
      "P1",
      "",
      "45m",
      "Home",
      "Errands",
      "@a @b",
      "Today",
    ]);
  });

  it("stay empty for details a task does not have", () => {
    expect(cells("Call")).toEqual([
      "",
      "",
      "",
      "",
      "",
      "Inbox",
      "",
      "",
      "Today",
    ]);
  });
});

describe("choosing columns", () => {
  it("adds and removes one, keeping the order", () => {
    expect(toggleColumn(["due", "labels"], "project")).toEqual([
      "due",
      "project",
      "labels",
    ]);
    expect(toggleColumn(["due", "labels"], "due")).toEqual(["labels"]);
  });
});

describe("sorting by a heading", () => {
  it("goes up, then down, then back to the view's order", () => {
    const up = { ...DEFAULT_DISPLAY, ...nextSort("due", DEFAULT_DISPLAY) };
    expect(columnSort("due", up)).toBe("ascending");
    const down = { ...up, ...nextSort("due", up) };
    expect(columnSort("due", down)).toBe("descending");
    expect(nextSort("due", down)).toEqual({
      sorting: "default",
      descending: false,
    });
  });

  it("is not offered for columns without a sort", () => {
    expect(columnSort("labels", DEFAULT_DISPLAY)).toBeUndefined();
    expect(columnSort("title", DEFAULT_DISPLAY)).toBe("none");
  });
});
