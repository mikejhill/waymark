/** @file The table layout's columns: what each is called, what it says, and how it sorts. */

import {
  COLUMNS,
  Dates,
  TaskLineText,
  type Column,
  type PlainDate,
  type Sorting,
  type Task,
} from "@waymark/core";
import { ReadingContexts, type WorkspaceState } from "@waymark/sync";

import type { DisplayOptions } from "./arrange.ts";
import { DateFormats } from "./date-text.ts";
import { People } from "./people.ts";

/** The columns of a list shown as a table. */
export class TableColumns {
  /** What each column is called. */
  static readonly columnNames: Readonly<Record<Column, string>> = {
    due: "Date",
    deadline: "Deadline",
    priority: "Priority",
    assignee: "Assignee",
    duration: "Duration",
    project: "Project",
    section: "Section",
    labels: "Labels",
    created: "Added",
  };
  /** The sort a column's heading applies; the rest cannot be sorted by. */
  static readonly #columnSorting: Readonly<
    Partial<Record<Column | "title", Sorting>>
  > = {
    title: "name",
    due: "smart",
    priority: "priority",
    created: "created",
  };
  /** What each column's cell says, or an empty string for nothing. */
  static readonly #cells: Readonly<
    Record<
      Column,
      (task: Task, state: WorkspaceState, today: PlainDate) => string
    >
  > = {
    due: (task, state, today) =>
      task.due === null
        ? ""
        : DateFormats.textOf(state).due(task.due, today).text,
    deadline: (task, state, today) =>
      task.deadline === null
        ? ""
        : DateFormats.textOf(state).label(Dates.parse(task.deadline), today),
    priority: (task) =>
      task.priority === 4 ? "" : `P${String(task.priority)}`,
    assignee: (task, state) => new People(state).assigneeName(task) ?? "",
    duration: (task) =>
      task.durationMinutes === null
        ? ""
        : // The heading already says what the "for" of the task line does.
          TaskLineText.duration(task.durationMinutes).replace(/^for /, ""),
    project: (task, state) => state.project.get(task.projectId)?.name ?? "",
    section: (task, state) =>
      state.section.get(task.sectionId ?? "")?.name ?? "",
    labels: (task) => task.labels.map((label) => `@${label}`).join(" "),
    // The instant is in UTC; people read the day it was for them.
    created: (task, state, today) =>
      DateFormats.textOf(state).label(
        new ReadingContexts(state).localDate(new Date(task.createdAt)),
        today,
      ),
  };

  /** What a task's cell says, or an empty string for nothing. */
  static cellText(
    column: Column,
    task: Task,
    state: WorkspaceState,
    today: PlainDate,
  ): string {
    return TableColumns.#cells[column](task, state, today);
  }

  /** Show or hide a column; columns always keep the same order. */
  static toggle(columns: readonly Column[], column: Column): Column[] {
    return COLUMNS.filter((known) =>
      known === column ? !columns.includes(column) : columns.includes(known),
    );
  }

  /** How a column is sorted now, for its heading; undefined when it cannot be sorted by. */
  static sortOf(
    column: Column | "title",
    options: DisplayOptions,
  ): "ascending" | "descending" | "none" | undefined {
    const sorting = TableColumns.#columnSorting[column];
    if (sorting === undefined) {
      return undefined;
    }
    if (options.sorting !== sorting) {
      return "none";
    }
    return options.descending ? "descending" : "ascending";
  }

  /** The options after pressing a column's heading: ascending, then descending, then the view's own order. */
  static nextSort(
    column: Column | "title",
    options: DisplayOptions,
  ): Pick<DisplayOptions, "sorting" | "descending"> {
    const now = TableColumns.sortOf(column, options);
    return now === "descending" || now === undefined
      ? { sorting: "default", descending: false }
      : {
          sorting: TableColumns.#columnSorting[column] ?? "default",
          descending: now === "ascending",
        };
  }
}
