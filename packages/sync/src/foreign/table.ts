/** @file CSV files: a list written as an outline, or a table with every list in it. */

import {
  CsvCells,
  CsvReader,
  type LineContext,
  type OutlineRow,
  type Priority,
  type TimeZone,
} from "@waymark/core";

import {
  below,
  plainTask,
  type ForeignFile,
  type ForeignList,
  type ForeignTask,
} from "./list.ts";
import { readDue, readReminders, zoneNamed } from "./when.ts";

/** The columns of a table, with the names apps give them; the first that is there counts. */
const COLUMNS = {
  id: ["taskid", "task id"],
  title: ["title", "name", "task name"],
  list: ["list name", "projects", "project", "project name", "list"],
  folder: ["folder name"],
  section: ["section/column", "section", "column name"],
  notes: ["notes", "description", "content"],
  labels: ["tags", "labels"],
  due: ["due date", "due"],
  start: ["start date"],
  repeat: ["repeat"],
  reminders: ["reminder"],
  allDay: ["is all day"],
  zone: ["timezone"],
  priority: ["priority"],
  status: ["status"],
  completed: ["completed time", "completed at"],
  assignee: ["assignee"],
  parent: ["parentid", "parent task"],
} as const satisfies Readonly<Record<string, readonly string[]>>;

/** One of the columns. */
type Column = keyof typeof COLUMNS;

/** Reads a line's cell by column; empty when there is none. */
type Row = (column: Column) => string;

/** How far down the heading can be; some apps write about the file first. */
const HEADING_WITHIN = 20;

/** Priorities in words, and as the numbers 5, 3, and 1 that some apps use, with 0 for none. */
const PRIORITIES: ReadonlyMap<string, Priority> = new Map([
  ["urgent", 1],
  ["highest", 1],
  ["high", 1],
  ["p1", 1],
  ["5", 1],
  ["medium", 2],
  ["p2", 2],
  ["3", 2],
  ["low", 3],
  ["p3", 3],
  ["1", 3],
]);

/** Where each column is, or null when a line is not the heading of a table. */
function headingOf(line: readonly string[]): Map<Column, number> | null {
  const names = line.map((cell) => cell.trim().toLowerCase());
  const found = new Map<Column, number>();
  for (const [column, options] of Object.entries(COLUMNS)) {
    const index = options
      .map((name) => names.indexOf(name))
      .find((at) => at !== -1);
    if (index !== undefined) {
      found.set(column as Column, index);
    }
  }
  return found.has("title") && (found.has("id") || found.has("list"))
    ? found
    : null;
}

/** The first of some texts that is not empty, or null. */
function firstOf(...texts: readonly string[]): string | null {
  return texts.find((text) => text !== "") ?? null;
}

/** When a line's task was done, or null while it is open. */
function completedAt(row: Row): string | null {
  const at = row("completed");
  const done = /^(?:[12]|done|completed?)$/i.test(row("status"));
  return at !== "" || done ? at : null;
}

/** When a line's task is due, and its reminders, with what could not be read in words. */
function datesOf(
  row: Row,
  zone: TimeZone,
): Pick<ForeignTask, "due" | "reminders"> & { readonly unread: string } {
  const allDay = row("allDay").toLowerCase() === "true";
  const { due, unread } = readDue(firstOf(row("due"), row("start")) ?? "", {
    // A whole day is the one it was where the task was made.
    zone: allDay ? (zoneNamed(row("zone")) ?? zone) : zone,
    named: allDay ? "" : row("zone"),
    allDay,
    rule: row("repeat"),
  });
  const written = row("reminders");
  if (due === null) {
    const reminders = written === "" ? "" : `Reminders: ${written}`;
    return { due, reminders: [], unread: below(unread, [reminders]) };
  }
  const read = readReminders(
    written.split(/[\s,]+/).filter((item) => item !== ""),
  );
  return {
    due,
    reminders: read.reminders,
    unread: below(unread, [read.unread]),
  };
}

/** The task a line describes. */
function taskOf(row: Row, index: number, zone: TimeZone): ForeignTask {
  const { due, reminders, unread } = datesOf(row, zone);
  const assignee = row("assignee");
  const id = firstOf(row("id")) ?? `line ${String(index)}`;
  return {
    ...plainTask(id, row("title")),
    parentId: firstOf(row("parent")),
    description: below(row("notes"), [
      unread,
      assignee === "" ? "" : `Assignee: ${assignee}`,
    ]),
    section: firstOf(row("section")),
    priority: PRIORITIES.get(row("priority").toLowerCase()) ?? 4,
    labels: row("labels").split(","),
    due,
    reminders,
    completedAt: completedAt(row),
  };
}

/** Point sub-tasks at their parents' ids where a file names parents by title. */
function withParentIds(tasks: readonly ForeignTask[]): ForeignTask[] {
  const ids = new Set(tasks.map(({ id }) => id));
  const byTitle = new Map(tasks.map(({ id, title }) => [title, id]));
  return tasks.map((task) =>
    task.parentId === null || ids.has(task.parentId)
      ? task
      : { ...task, parentId: byTitle.get(task.parentId) ?? null },
  );
}

/** A table's lists. */
function listsIn(
  lines: readonly (readonly string[])[],
  columns: ReadonlyMap<Column, number>,
  name: string,
  zone: TimeZone,
): ForeignFile {
  const lists = new Map<
    string,
    { folder: string | null; tasks: ForeignTask[] }
  >();
  let skipped = 0;
  let last = name;
  for (const [index, line] of lines.entries()) {
    const row: Row = (column) => (line[columns.get(column) ?? -1] ?? "").trim();
    if (row("title") === "") {
      skipped += line.some((cell) => cell.trim() !== "") ? 1 : 0;
      continue;
    }
    // A task in several lists is in the first. A sub-task may name none, and follows its parent.
    const [first = ""] = row("list").split(",");
    const otherwise = row("parent") === "" ? name : last;
    last = firstOf(first.trim()) ?? otherwise;
    const list = lists.get(last) ?? {
      folder: firstOf(row("folder")),
      tasks: [],
    };
    list.tasks.push(taskOf(row, index, zone));
    lists.set(last, list);
  }
  return {
    skipped,
    lists: [...lists].map(([listName, { folder, tasks }]) => ({
      name: listName,
      folder,
      description: "",
      sections: [],
      tasks: withParentIds(tasks),
    })),
  };
}

/** An outline's rows as a list. Each task is inside the last one that is less deep. */
function listFrom(rows: readonly OutlineRow[], name: string): ForeignList {
  const sections: string[] = [];
  const tasks: ForeignTask[] = [];
  let parents: string[] = [];
  for (const row of rows) {
    if (row.kind === "section") {
      sections.push(row.name);
      parents = [];
      continue;
    }
    const { draft } = row;
    const id = String(tasks.length);
    parents = parents.slice(0, row.depth);
    tasks.push({
      ...plainTask(id, draft.title),
      parentId: parents.at(-1) ?? null,
      description: row.description,
      section: sections.at(-1) ?? null,
      priority: draft.priority ?? 4,
      labels: draft.labels,
      due: draft.due,
      deadline: draft.deadline,
      durationMinutes: draft.durationMinutes,
      reminders: draft.reminders,
      uncompletable: draft.uncompletable,
    });
    parents.push(id);
  }
  return { name, folder: null, description: "", sections, tasks };
}

/**
 * Read a CSV file.
 * @param text - The file.
 * @param name - What to call the list when the file does not say.
 * @param line - What dates in words are read in.
 * @param zone - The account's time zone.
 * @throws {ValidationError} When no line names the columns.
 */
export function readTable(
  text: string,
  name: string,
  line: LineContext,
  zone: TimeZone,
): ForeignFile {
  const lines = CsvCells.cells(text);
  for (const [index, cells] of lines.slice(0, HEADING_WITHIN).entries()) {
    const columns = headingOf(cells);
    if (columns !== null) {
      return listsIn(lines.slice(index + 1), columns, name, zone);
    }
  }
  const { rows, skipped } = CsvReader.read(text, {
    ...line,
    // The file says where its tasks go, so # and / are plain text.
    projects: [],
    sections: new Map(),
  });
  return { lists: [listFrom(rows, name)], skipped };
}
