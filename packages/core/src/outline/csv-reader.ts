/** @file Lists as CSV files: one row per section or task, with a column for each part of a task. */

import {
  TaskLineText,
  TaskLineParser,
  type LineContext,
  type TaskDraft,
  type TokenKind,
} from "../grammar/index.ts";
import { ValidationError } from "../shared/errors.ts";
import { CSV_FORMULA, CsvCells } from "./csv-cells.ts";
import type { OutlineRow } from "./outline.ts";

/** What a file holds. */
export interface CsvTable {
  readonly rows: readonly OutlineRow[];
  /** How many lines were neither a task, a section, nor a note. */
  readonly skipped: number;
}

/** One of the columns. */
type Column =
  | "type"
  | "title"
  | "description"
  | "indent"
  | "date"
  | "deadline"
  | "duration"
  | "reminders"
  | "priority"
  | "labels"
  | "assignee";

/** A line of a file, by column. */
type Cells = Readonly<Record<Column, string>>;

/** A cell that says one part of a task, as the phrase a task line would use for it. */
interface Phrase {
  /** The part it says. */
  readonly kind: TokenKind;
  readonly name: string;
  readonly cell: string;
  readonly phrase: string;
}

/** Reads CSV files, from this app or another, as lists. */
export class CsvReader {
  /** The headings each column is known by. */
  static readonly #headings: ReadonlyMap<Column, readonly string[]> = new Map<
    Column,
    readonly string[]
  >([
    ["type", ["type"]],
    ["title", ["title", "content", "task", "name", "summary"]],
    ["description", ["description", "notes"]],
    ["indent", ["indent", "level"]],
    ["date", ["date", "due", "due date"]],
    ["deadline", ["deadline"]],
    ["duration", ["duration"]],
    ["reminders", ["reminders"]],
    ["priority", ["priority"]],
    ["labels", ["labels", "tags"]],
    ["assignee", ["assignee", "responsible"]],
  ]);
  static readonly #noCells: Cells = {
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
  static readonly #maxTitle = 500;
  /** The kinds of token each column is for, which are then plain text in a title. */
  static readonly #kinds: readonly (readonly [Column, TokenKind])[] = [
    ["date", "due"],
    ["deadline", "deadline"],
    ["duration", "duration"],
    ["reminders", "reminder"],
    ["priority", "priority"],
    ["labels", "label"],
    ["assignee", "assignee"],
  ];

  /**
   * Read a CSV file. Only a title column is needed; what a title says about dates, labels, and
   * so on counts unless the file has a column for it.
   *
   * @throws {ValidationError} When the first line names no title column.
   */
  static read(text: string, context: LineContext): CsvTable {
    const [heading = [], ...lines] = CsvCells.cells(text);
    const columns = CsvReader.#columnsOf(heading);
    if (!columns.includes("title")) {
      throw new ValidationError(
        "The first line of the file must name its columns, and one must be Title",
      );
    }
    const literal = new Set(
      CsvReader.#kinds
        .filter(([column]) => columns.includes(column))
        .map(([, kind]) => kind),
    );
    const rows: OutlineRow[] = [];
    const skipped = lines.filter(
      (line) =>
        !CsvReader.#addLine(
          rows,
          CsvReader.#byColumn(line, columns),
          literal,
          context,
        ),
    ).length;
    return { rows, skipped };
  }

  /** The column each place in the heading stands for; null for one that is not known. */
  static #columnsOf(heading: readonly string[]): (Column | null)[] {
    const known = [...CsvReader.#headings];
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
  static #byColumn(
    line: readonly string[],
    columns: readonly (Column | null)[],
  ): Cells {
    const cells: Record<Column, string> = { ...CsvReader.#noCells };
    columns.forEach((column, index) => {
      if (column !== null) {
        const value = line[index] ?? "";
        cells[column] = (
          value.startsWith("'") && CSV_FORMULA.test(value)
            ? value.slice(1)
            : value
        ).trim();
      }
    });
    return cells;
  }

  /** Split a list in a cell. */
  static #listIn(cell: string, separator: RegExp): string[] {
    return cell
      .split(separator)
      .map((item) => item.trim())
      .filter((item) => item !== "");
  }

  /** The phrases for a line's cells, apart from its title and description. */
  static #phrasesOf(cells: Cells): Phrase[] {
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
      ...CsvReader.#listIn(cells.reminders, /;/).flatMap((item) =>
        one("reminder", item, (cell) => `!${minutes(cell.replace(/^!/, ""))}`),
      ),
      ...CsvReader.#listIn(cells.labels, /[\s,;]+/).flatMap((item) =>
        one("label", item, (cell) => `@${cell.replace(/^@/, "")}`),
      ),
    ];
  }

  /** Two drafts of one task as one; the first wins where both say something. */
  static #merged(first: TaskDraft, second: TaskDraft): TaskDraft {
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
  static #saysOnly(kind: TokenKind, part: TaskDraft): boolean {
    const kinds = part.tokens.map((token) => token.kind);
    return (
      part.title === "" &&
      kinds.length > 0 &&
      kinds.every((found) => found === kind)
    );
  }

  /** Only what a cell says about its own column. A date with `2pm-4pm` also says how long. */
  static #about(kind: TokenKind, part: TaskDraft): TaskDraft {
    const own = <T>(wanted: TokenKind, value: T, none: T): T =>
      wanted === kind ? value : none;
    return {
      ...part,
      due: own("due", part.due, null),
      deadline: own("deadline", part.deadline, null),
      durationMinutes:
        kind === "duration" ||
        (kind === "due" && CsvReader.#saysOnly(kind, part))
          ? part.durationMinutes
          : null,
      priority: own("priority", part.priority, null),
      assigneeName: own("assignee", part.assigneeName, null),
      labels: own("label", part.labels, []),
      reminders: own("reminder", part.reminders, []),
    };
  }

  /** Text to add below a description. */
  static #below(description: string, lines: readonly string[]): string {
    return [description, ...lines].filter((line) => line !== "").join("\n");
  }

  /** The task a line describes. Cells it cannot read go in the description rather than get lost. */
  static #taskFrom(
    cells: Cells,
    literal: ReadonlySet<TokenKind>,
    context: LineContext,
  ): Extract<OutlineRow, { kind: "task" }> {
    const starred = cells.title.startsWith("* ");
    const words = starred ? cells.title.slice(2) : cells.title;
    const title = TaskLineText.escapeTitle(
      /^\\+\* /.test(words) ? words.slice(1) : words,
      context,
      literal,
    );
    let draft = TaskLineParser.parse(starred ? `* ${title}` : title, context);
    const unread: string[] = [];
    for (const { kind, name, cell, phrase } of CsvReader.#phrasesOf(cells)) {
      const part = TaskLineParser.parse(phrase, context);
      if (part.title === "") {
        draft = CsvReader.#merged(draft, CsvReader.#about(kind, part));
      }
      if (!CsvReader.#saysOnly(kind, part)) {
        unread.push(`${name}: ${cell}`);
      }
    }
    const level = Number.parseInt(cells.indent, 10);
    const tooLong = draft.title.length > CsvReader.#maxTitle;
    return {
      kind: "task",
      depth: Number.isNaN(level) ? 0 : Math.max(0, level - 1),
      draft: {
        ...draft,
        title:
          draft.title === ""
            ? cells.title
            : draft.title.slice(0, CsvReader.#maxTitle),
      },
      description: CsvReader.#below(cells.description, [
        ...(tooLong ? [draft.title] : []),
        ...unread,
      ]),
    };
  }

  /** Add a note to the task above it. */
  static #withNote(rows: OutlineRow[], note: string): boolean {
    const last = rows.at(-1);
    if (last?.kind !== "task") {
      return false;
    }
    rows[rows.length - 1] = {
      ...last,
      description: CsvReader.#below(last.description, [note]),
    };
    return true;
  }

  /** Add what a line describes to the rows; false when it describes nothing a list can hold. */
  static #addLine(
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
        rows.push(CsvReader.#taskFrom(cells, literal, context));
        return true;
      case "meta":
        // How another app showed the list, which is nothing to keep.
        return true;
      case "note":
        return CsvReader.#withNote(rows, cells.title);
      default:
        return false;
    }
  }
}
