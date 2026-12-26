/** @file Tests for the table layout's columns. */

import { COLUMNS } from "@waymark/core";
import { describe, expect, it } from "vitest";

import {
  ProjectActions,
  TaskLineActions,
  TableColumns,
  DEFAULT_DISPLAY,
  ReadingContexts,
} from "../src/workspace/index.ts";
import { Workspaces, Workspace } from "./workspace-fixtures.ts";

/** Reads the cells of a task. */
class Cells {
  /** Every cell of the only task typed as a line. */
  static cells(line: string): string[] {
    const ws = new Workspace();
    ws.run(new ProjectActions(ws.context()).add("Home", null));
    ws.run(
      new ProjectActions(ws.context()).addSection(
        ws.projectId("Home"),
        "Errands",
      ),
    );
    ws.run(
      new TaskLineActions(ws.context()).add(
        ws.draft(line),
        Workspaces.noDefaults,
      ),
    );
    const task = ws.task("Call");
    return COLUMNS.map((column) =>
      TableColumns.cellText(
        column,
        task,
        ws.state,
        new ReadingContexts(ws.state).localDate(ws.now),
      ),
    );
  }
}

describe("table cells", () => {
  it("say what each column holds", () => {
    expect(
      Cells.cells(
        "Call tomorrow 9am {next fri} p1 for 45m #Home /Errands @a @b",
      ),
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
    expect(Cells.cells("Call")).toStrictEqual([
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
    expect(TableColumns.toggle(["due", "labels"], "project")).toStrictEqual([
      "due",
      "project",
      "labels",
    ]);
    expect(TableColumns.toggle(["due", "labels"], "due")).toStrictEqual([
      "labels",
    ]);
  });
});

describe("sorting by a heading", () => {
  it("goes up, then down, then back to the view's order", () => {
    const up = {
      ...DEFAULT_DISPLAY,
      ...TableColumns.nextSort("due", DEFAULT_DISPLAY),
    };
    expect(TableColumns.sortOf("due", up)).toBe("ascending");
    const down = { ...up, ...TableColumns.nextSort("due", up) };
    expect(TableColumns.sortOf("due", down)).toBe("descending");
    expect(TableColumns.nextSort("due", down)).toStrictEqual({
      sorting: "default",
      descending: false,
    });
  });

  it("is not offered for columns without a sort", () => {
    expect(TableColumns.sortOf("labels", DEFAULT_DISPLAY)).toBeUndefined();
    expect(TableColumns.sortOf("title", DEFAULT_DISPLAY)).toBe("none");
  });
});
