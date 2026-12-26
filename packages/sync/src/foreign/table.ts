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
  ForeignTasks,
  type ForeignFile,
  type ForeignList,
  type ForeignTask,
} from "./list.ts";
import { ReminderReader } from "./reminder-reader.ts";
import { DueReader } from "./when.ts";
import { ZoneNames } from "./zone-names.ts";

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

/** Reads tables of tasks. */
export class TableReader {
  /** How far down the heading can be; some apps write about the file first. */
  static readonly #headingWithin = 20;
  /** Priorities in words, and as the numbers 5, 3, and 1 that some apps use, with 0 for none. */
  static readonly #priorities: ReadonlyMap<string, Priority> = new Map([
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

  readonly #zone: TimeZone;

  constructor(zone: TimeZone) {
    this.#zone = zone;
  }

  /**
   * Read a CSV file.
   * @param text - The file.
   * @param name - What to call the list when the file does not say.
   * @param line - What dates in words are read in.
   * @throws {ValidationError} When no line names the columns.
   */
  read(text: string, name: string, line: LineContext): ForeignFile {
    const lines = CsvCells.cells(text);
    for (const [index, cells] of lines
      .slice(0, TableReader.#headingWithin)
      .entries()) {
      const columns = TableReader.#headingOf(cells);
      if (columns !== null) {
        return this.#listsIn(lines.slice(index + 1), columns, name);
      }
    }
    const { rows, skipped } = CsvReader.read(text, {
      ...line,
      // The file says where its tasks go, so # and / are plain text.
      projects: [],
      sections: new Map(),
    });
    return { lists: [TableReader.#listFrom(rows, name)], skipped };
  }

  /** Where each column is, or null when a line is not the heading of a table. */
  static #headingOf(line: readonly string[]): Map<Column, number> | null {
    const names = line.map((cell) => cell.trim().toLowerCase());
    const found = new Map<Column, number>();
    for (const [column, options] of Object.entries(COLUMNS)) {
      const index = options
        .map((name) => names.indexOf(name))
        .find((at) => at !== -1);
      if (index !== undefined) {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the names are those of the columns
        found.set(column as Column, index);
      }
    }
    return found.has("title") && (found.has("id") || found.has("list"))
      ? found
      : null;
  }

  /** The first of some texts that is not empty, or null. */
  static #firstOf(...texts: readonly string[]): string | null {
    return texts.find((text) => text !== "") ?? null;
  }

  /** When a line's task was done, or null while it is open. */
  static #completedAt(row: Row): string | null {
    const at = row("completed");
    const done = /^(?:[12]|done|completed?)$/i.test(row("status"));
    return at !== "" || done ? at : null;
  }

  /** When a line's task is due, and its reminders, with what could not be read in words. */
  #datesOf(
    row: Row,
  ): Pick<ForeignTask, "due" | "reminders"> & { readonly unread: string } {
    const allDay = row("allDay").toLowerCase() === "true";
    const { due, unread } = DueReader.read(
      TableReader.#firstOf(row("due"), row("start")) ?? "",
      {
        // A whole day is the one it was where the task was made.
        zone: allDay ? (ZoneNames.find(row("zone")) ?? this.#zone) : this.#zone,
        named: allDay ? "" : row("zone"),
        allDay,
        rule: row("repeat"),
      },
    );
    const written = row("reminders");
    if (due === null) {
      const reminders = written === "" ? "" : `Reminders: ${written}`;
      return {
        due,
        reminders: [],
        unread: ForeignTasks.below(unread, [reminders]),
      };
    }
    const read = ReminderReader.read(
      written.split(/[\s,]+/).filter((item) => item !== ""),
    );
    return {
      due,
      reminders: read.reminders,
      unread: ForeignTasks.below(unread, [read.unread]),
    };
  }

  /** The task a line describes. */
  #taskOf(row: Row, index: number): ForeignTask {
    const { due, reminders, unread } = this.#datesOf(row);
    const assignee = row("assignee");
    const id = TableReader.#firstOf(row("id")) ?? `line ${String(index)}`;
    return {
      ...ForeignTasks.plain(id, row("title")),
      parentId: TableReader.#firstOf(row("parent")),
      description: ForeignTasks.below(row("notes"), [
        unread,
        assignee === "" ? "" : `Assignee: ${assignee}`,
      ]),
      section: TableReader.#firstOf(row("section")),
      priority: TableReader.#priorities.get(row("priority").toLowerCase()) ?? 4,
      labels: row("labels").split(","),
      due,
      reminders,
      completedAt: TableReader.#completedAt(row),
    };
  }

  /** Point sub-tasks at their parents' ids where a file names parents by title. */
  static #withParentIds(tasks: readonly ForeignTask[]): ForeignTask[] {
    const ids = new Set(tasks.map(({ id }) => id));
    const byTitle = new Map(tasks.map(({ id, title }) => [title, id]));
    return tasks.map((task) =>
      task.parentId === null || ids.has(task.parentId)
        ? task
        : { ...task, parentId: byTitle.get(task.parentId) ?? null },
    );
  }

  /** A table's lists. */
  #listsIn(
    lines: readonly (readonly string[])[],
    columns: ReadonlyMap<Column, number>,
    name: string,
  ): ForeignFile {
    const lists = new Map<
      string,
      { folder: string | null; tasks: ForeignTask[] }
    >();
    let skipped = 0;
    let last = name;
    for (const [index, line] of lines.entries()) {
      const row: Row = (column) =>
        (line[columns.get(column) ?? -1] ?? "").trim();
      if (row("title") === "") {
        skipped += line.some((cell) => cell.trim() !== "") ? 1 : 0;
        continue;
      }
      // A task in several lists is in the first. A sub-task may name none, and follows its parent.
      const [first = ""] = row("list").split(",");
      const otherwise = row("parent") === "" ? name : last;
      last = TableReader.#firstOf(first.trim()) ?? otherwise;
      const list = lists.get(last) ?? {
        folder: TableReader.#firstOf(row("folder")),
        tasks: [],
      };
      list.tasks.push(this.#taskOf(row, index));
      lists.set(last, list);
    }
    return {
      skipped,
      lists: [...lists].map(([listName, { folder, tasks }]) => ({
        name: listName,
        folder,
        description: "",
        sections: [],
        tasks: TableReader.#withParentIds(tasks),
      })),
    };
  }

  /** An outline's rows as a list. Each task is inside the last one that is less deep. */
  static #listFrom(rows: readonly OutlineRow[], name: string): ForeignList {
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
        ...ForeignTasks.plain(id, draft.title),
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
}
