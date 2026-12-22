/** @file Lists as CSV files: one row per section or task, with a column for each part of a task. */

import {
  escapeTitle,
  formatDue,
  parseTaskLine,
  type LineContext,
  type LineFields,
  type TaskDraft,
  type TokenKind,
} from "../grammar/index.js";
import type { Due, Reminder } from "../model/index.js";
import { ValidationError } from "../shared/errors.js";

import type { OutlineRow } from "./outline.js";

/** A section or task to write to a file. */
export type CsvTask =
  | { readonly kind: "section"; readonly name: string }
  | {
      readonly kind: "task";
      readonly depth: number;
      readonly fields: Omit<LineFields, "projectName" | "sectionName">;
      readonly description: string;
    };

/** What a file holds. */
export interface CsvTable {
  readonly rows: readonly OutlineRow[];
  /** How many lines were neither a task, a section, nor a note. */
  readonly skipped: number;
}

/** The columns a file can have, with the names other apps give them. */
const COLUMNS = {
  type: ["type"],
  title: ["title", "content", "task", "name", "summary"],
  description: ["description", "notes"],
  indent: ["indent", "level"],
  date: ["date", "due", "due date"],
  deadline: ["deadline"],
  duration: ["duration"],
  reminders: ["reminders"],
  priority: ["priority"],
  labels: ["labels", "tags"],
  assignee: ["assignee", "responsible"],
} as const satisfies Readonly<Record<string, readonly string[]>>;

/** One of the columns. */
type Column = keyof typeof COLUMNS;

/** A line of a file, by column. */
type Cells = Readonly<Record<Column, string>>;

const HEADINGS = [
  "Type",
  "Title",
  "Description",
  "Indent",
  "Date",
  "Deadline",
  "Duration",
  "Reminders",
  "Priority",
  "Labels",
  "Assignee",
];

const NO_CELLS: Cells = {
  type: "",
  title: "",
  description: "",
  indent: "",
  date: "",
  deadline: "",
  duration: "",
  reminders: "",
  priority: "",
  labels: "",
  assignee: "",
};

/** Text a spreadsheet would run as a formula, or that was marked as text before. */
const FORMULA = /^'*[=+\-@\t]/;
const MAX_TITLE = 500;

/** Write one cell: never a formula, and in quotes when it needs them. */
function cellText(value: string): string {
  const text = FORMULA.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** A due as a cell: a date a spreadsheet understands, or the phrase of a repeating one. */
function dueCell(due: Due | null): string {
  if (due === null) {
    return "";
  }
  if (due.recurrence !== null) {
    return formatDue(due);
  }
  return due.time === null ? due.date : `${due.date} ${due.time}`;
}

/** A reminder as part of a cell. */
function reminderCell(reminder: Reminder): string {
  return reminder.kind === "before"
    ? `${String(reminder.minutes)}m`
    : dueCell(reminder.due);
}

/** The line for a section or task. */
function lineFor(row: CsvTask): readonly string[] {
  if (row.kind === "section") {
    return ["section", row.name, "", "", "", "", "", "", "", "", ""];
  }
  const { fields } = row;
  const title = /^\\*\* /.test(fields.title)
    ? `\\${fields.title}`
    : fields.title;
  return [
    "task",
    fields.uncompletable ? `* ${title}` : title,
    row.description,
    String(row.depth + 1),
    dueCell(fields.due),
    fields.deadline ?? "",
    fields.durationMinutes === null ? "" : `${String(fields.durationMinutes)}m`,
    fields.reminders.map(reminderCell).join("; "),
    String(fields.priority),
    fields.labels.join(", "),
    fields.assigneeName ?? "",
  ];
}

/** Write sections and tasks as a CSV file. */
export function writeCsv(rows: readonly CsvTask[]): string {
  const lines = [HEADINGS, ...rows.map(lineFor)].map((cells) =>
    cells.map(cellText).join(","),
  );
  // The mark at the start tells spreadsheets that the text is UTF-8.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** The delimiter a file uses: the one its first line has most of. */
function delimiterOf(text: string): string {
  const first = /^[^\r\n]*/.exec(text)?.[0] ?? "";
  const count = (delimiter: string): number => first.split(delimiter).length;
  return [";", "\t"].reduce(
    (best, other) => (count(other) > count(best) ? other : best),
    ",",
  );
}

/** The cell that starts at an offset, and where it ends. */
function cellAt(
  text: string,
  start: number,
  delimiter: string,
): { readonly cell: string; readonly end: number } {
  const quoted = /"([^"]*(?:""[^"]*)*)"?/y;
  quoted.lastIndex = start;
  const match = quoted.exec(text);
  const inside = (match?.[1] ?? "").replaceAll('""', '"');
  let end = start + (match?.[0].length ?? 0);
  const from = end;
  while (end < text.length && !`${delimiter}\r\n`.includes(text[end] ?? "")) {
    end++;
  }
  return { cell: inside + text.slice(from, end), end };
}

/** Split a CSV file into lines of cells. Quoted cells may hold delimiters and line breaks. */
export function readCells(source: string): string[][] {
  const text = source.replace(/^\uFEFF/, "");
  const delimiter = delimiterOf(text);
  const lines: string[][] = [];
  let line: string[] = [];
  let at = 0;
  while (at < text.length) {
    const { cell, end } = cellAt(text, at, delimiter);
    line.push(cell);
    at = end + (text.startsWith("\r\n", end) ? 2 : 1);
    if (text[end] !== delimiter) {
      lines.push(line);
      line = [];
    }
  }
  return line.length === 0 ? lines : [...lines, line];
}

/** The column each place in the heading stands for; null for one that is not known. */
function columnsOf(heading: readonly string[]): (Column | null)[] {
  const known = Object.entries(COLUMNS) as [Column, readonly string[]][];
  const columns = heading.map((cell) => {
    const name = cell.trim().toLowerCase();
    return known.find(([, names]) => names.includes(name))?.[0] ?? null;
  });
  // A column can appear under two names; the first one counts.
  return columns.map((column, index) =>
    columns.indexOf(column) === index ? column : null,
  );
}

/** A line's cells by column, without the marks that keep them from running as formulas. */
function byColumn(
  line: readonly string[],
  columns: readonly (Column | null)[],
): Cells {
  const cells: Record<Column, string> = { ...NO_CELLS };
  columns.forEach((column, index) => {
    if (column !== null) {
      const value = line[index] ?? "";
      cells[column] = (
        value.startsWith("'") && FORMULA.test(value) ? value.slice(1) : value
      ).trim();
    }
  });
  return cells;
}

/** A cell that says one part of a task, as the phrase a task line would use for it. */
interface Phrase {
  /** The part it says. */
  readonly kind: TokenKind;
  readonly name: string;
  readonly cell: string;
  readonly phrase: string;
}

/** Split a list in a cell. */
function listIn(cell: string, separator: RegExp): string[] {
  return cell
    .split(separator)
    .map((item) => item.trim())
    .filter((item) => item !== "");
}

/** The phrases for a line's cells, apart from its title and description. */
function phrasesOf(cells: Cells): Phrase[] {
  const minutes = (cell: string): string =>
    /^\d+$/.test(cell) ? `${cell}m` : cell;
  const one = (
    kind: TokenKind,
    cell: string,
    phrase: (cell: string) => string,
    name = `${kind.charAt(0).toUpperCase()}${kind.slice(1)}`,
  ): Phrase[] =>
    cell === "" ? [] : [{ kind, name, cell, phrase: phrase(cell) }];
  return [
    ...one("due", cells.date, (cell) => cell, "Date"),
    ...one("deadline", cells.deadline, (cell) => `{${cell}}`),
    ...one("duration", cells.duration, (cell) => `for ${minutes(cell)}`),
    ...one("priority", cells.priority, (cell) =>
      /^\d/.test(cell) ? `p${cell}` : cell.toLowerCase(),
    ),
    ...one("assignee", cells.assignee, (cell) => `+${cell}`),
    ...listIn(cells.reminders, /;/).flatMap((item) =>
      one("reminder", item, (cell) => `!${minutes(cell.replace(/^!/, ""))}`),
    ),
    ...listIn(cells.labels, /[\s,;]+/).flatMap((item) =>
      one("label", item, (cell) => `@${cell.replace(/^@/, "")}`),
    ),
  ];
}

/** Two drafts of one task as one; the first wins where both say something. */
function merged(first: TaskDraft, second: TaskDraft): TaskDraft {
  return {
    ...first,
    due: first.due ?? second.due,
    deadline: first.deadline ?? second.deadline,
    durationMinutes: first.durationMinutes ?? second.durationMinutes,
    priority: first.priority ?? second.priority,
    assigneeName: first.assigneeName ?? second.assigneeName,
    labels: [...first.labels, ...second.labels],
    reminders: [...first.reminders, ...second.reminders],
  };
}

/** Whether a cell says something about its own column and nothing else. */
function saysOnly(kind: TokenKind, part: TaskDraft): boolean {
  const kinds = part.tokens.map((token) => token.kind);
  return (
    part.title === "" &&
    kinds.length > 0 &&
    kinds.every((found) => found === kind)
  );
}

/** Only what a cell says about its own column. A date with `2pm-4pm` also says how long. */
function about(kind: TokenKind, part: TaskDraft): TaskDraft {
  const own = <T>(wanted: TokenKind, value: T, none: T): T =>
    wanted === kind ? value : none;
  return {
    ...part,
    due: own("due", part.due, null),
    deadline: own("deadline", part.deadline, null),
    durationMinutes:
      kind === "duration" || (kind === "due" && saysOnly(kind, part))
        ? part.durationMinutes
        : null,
    priority: own("priority", part.priority, null),
    assigneeName: own("assignee", part.assigneeName, null),
    labels: own("label", part.labels, []),
    reminders: own("reminder", part.reminders, []),
  };
}

/** The kinds of token each column is for, which are then plain text in a title. */
const KINDS: readonly (readonly [Column, TokenKind])[] = [
  ["date", "due"],
  ["deadline", "deadline"],
  ["duration", "duration"],
  ["reminders", "reminder"],
  ["priority", "priority"],
  ["labels", "label"],
  ["assignee", "assignee"],
];

/** Text to add below a description. */
function below(description: string, lines: readonly string[]): string {
  return [description, ...lines].filter((line) => line !== "").join("\n");
}

/** The task a line describes. Cells it cannot read go in the description rather than get lost. */
function taskFrom(
  cells: Cells,
  literal: ReadonlySet<TokenKind>,
  context: LineContext,
): Extract<OutlineRow, { kind: "task" }> {
  const starred = cells.title.startsWith("* ");
  const words = starred ? cells.title.slice(2) : cells.title;
  const title = escapeTitle(
    /^\\+\* /.test(words) ? words.slice(1) : words,
    context,
    literal,
  );
  let draft = parseTaskLine(starred ? `* ${title}` : title, context);
  const unread: string[] = [];
  for (const { kind, name, cell, phrase } of phrasesOf(cells)) {
    const part = parseTaskLine(phrase, context);
    if (part.title === "") {
      draft = merged(draft, about(kind, part));
    }
    if (!saysOnly(kind, part)) {
      unread.push(`${name}: ${cell}`);
    }
  }
  const tooLong = draft.title.length > MAX_TITLE;
  return {
    kind: "task",
    depth: Math.max(0, (Number.parseInt(cells.indent, 10) || 1) - 1),
    draft: {
      ...draft,
      title: draft.title === "" ? cells.title : draft.title.slice(0, MAX_TITLE),
    },
    description: below(cells.description, [
      ...(tooLong ? [draft.title] : []),
      ...unread,
    ]),
  };
}

/** Add a note to the task above it. */
function withNote(rows: OutlineRow[], note: string): boolean {
  const last = rows.at(-1);
  if (last?.kind !== "task") {
    return false;
  }
  rows[rows.length - 1] = {
    ...last,
    description: below(last.description, [note]),
  };
  return true;
}

/** Add what a line describes to the rows; false when it describes nothing a list can hold. */
function addLine(
  rows: OutlineRow[],
  cells: Cells,
  literal: ReadonlySet<TokenKind>,
  context: LineContext,
): boolean {
  if (cells.title === "") {
    // Blank lines separate sections in many files and lose nothing.
    return Object.values(cells).every((cell) => cell === "");
  }
  switch (cells.type.toLowerCase()) {
    case "section":
      rows.push({ kind: "section", name: cells.title.slice(0, 120) });
      return true;
    case "":
    case "task":
      rows.push(taskFrom(cells, literal, context));
      return true;
    case "meta":
      // How another app showed the list, which is nothing to keep.
      return true;
    case "note":
      return withNote(rows, cells.title);
    default:
      return false;
  }
}

/**
 * Read a CSV file. Only a title column is needed; what a title says about dates, labels, and
 * so on counts unless the file has a column for it.
 *
 * @throws {ValidationError} When the first line names no title column.
 */
export function readCsv(text: string, context: LineContext): CsvTable {
  const [heading = [], ...lines] = readCells(text);
  const columns = columnsOf(heading);
  if (!columns.includes("title")) {
    throw new ValidationError(
      "The first line of the file must name its columns, and one must be Title",
    );
  }
  const literal = new Set(
    KINDS.filter(([column]) => columns.includes(column)).map(
      ([, kind]) => kind,
    ),
  );
  const rows: OutlineRow[] = [];
  const skipped = lines.filter(
    (line) => !addLine(rows, byColumn(line, columns), literal, context),
  ).length;
  return { rows, skipped };
}
