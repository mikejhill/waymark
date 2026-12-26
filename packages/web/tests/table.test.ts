/** @file Tests for the table layout's columns. */

import { COLUMNS } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  ProjectActions,
  TaskLineActions,
  cellText,
  columnSort,
  DEFAULT_DISPLAY,
  ReadingContexts,
  nextSort,
  toggleColumn,
} from "../src/workspace/index.ts";
import { NO_DEFAULTS, Workspace } from "./workspace-fixtures.ts";

/** Every cell of the only task typed as a line. */
function cells(line: string): string[] {
  const ws = new Workspace();
  ws.run(new ProjectActions(ws.context()).add("Home", null));
  ws.run(
    new ProjectActions(ws.context()).addSection(
      ws.projectId("Home"),
      "Errands",
    ),
  );
  ws.run(new TaskLineActions(ws.context()).add(ws.draft(line), NO_DEFAULTS));
  const task = ws.task("Call");
  return COLUMNS.map((column) =>
    cellText(
      column,
      task,
      ws.state,
      new ReadingContexts(ws.state).localDate(ws.now),
    ),
  );
}

describe("table cells", () => {
  it("say what each column holds", () => {
    expect(
      cells("Call tomorrow 9am {next fri} p1 for 45m #Home /Errands @a @b"),
    ).toStrictEqual([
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
    expect(cells("Call")).toStrictEqual([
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
    expect(toggleColumn(["due", "labels"], "project")).toStrictEqual([
      "due",
      "project",
      "labels",
    ]);
    expect(toggleColumn(["due", "labels"], "due")).toStrictEqual(["labels"]);
  });
});

describe("sorting by a heading", () => {
  it("goes up, then down, then back to the view's order", () => {
    const up = { ...DEFAULT_DISPLAY, ...nextSort("due", DEFAULT_DISPLAY) };
    expect(columnSort("due", up)).toBe("ascending");
    const down = { ...up, ...nextSort("due", up) };
    expect(columnSort("due", down)).toBe("descending");
    expect(nextSort("due", down)).toStrictEqual({
      sorting: "default",
      descending: false,
    });
  });

  it("is not offered for columns without a sort", () => {
    expect(columnSort("labels", DEFAULT_DISPLAY)).toBeUndefined();
    expect(columnSort("title", DEFAULT_DISPLAY)).toBe("none");
  });
});
