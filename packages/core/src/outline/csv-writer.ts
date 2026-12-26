/** @file Writes lists as CSV files. */

import { DateText, type LineFields } from "../grammar/index.ts";
import type { Due, Reminder } from "../model/index.ts";
import { CSV_FORMULA } from "./csv-cells.ts";

/** A section or task to write to a file. */
export type CsvTask =
  | { readonly kind: "section"; readonly name: string }
  | {
      readonly kind: "task";
      readonly depth: number;
      readonly fields: Omit<LineFields, "projectName" | "sectionName">;
      readonly description: string;
    };

/** Writes lists as CSV files. */
export class CsvWriter {
  static readonly #headings = [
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

  /** Write sections and tasks as a CSV file. */
  static write(rows: readonly CsvTask[]): string {
    const lines = [
      CsvWriter.#headings,
      ...rows.map((row) => CsvWriter.#lineFor(row)),
    ].map((cells) =>
      cells.map((value) => CsvWriter.#cellText(value)).join(","),
    );
    // The mark at the start tells spreadsheets that the text is UTF-8.
    return `\uFEFF${lines.join("\r\n")}\r\n`;
  }

  /** Write one cell: never a formula, and in quotes when it needs them. */
  static #cellText(value: string): string {
    const text = CSV_FORMULA.test(value) ? `'${value}` : value;
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  }

  /** A due as a cell: a date a spreadsheet understands, or the phrase of a repeating one. */
  static #dueCell(due: Due | null): string {
    if (due === null) {
      return "";
    }
    if (due.recurrence !== null) {
      return DateText.due(due);
    }
    return due.time === null ? due.date : `${due.date} ${due.time}`;
  }

  /** A reminder as part of a cell. */
  static #reminderCell(reminder: Reminder): string {
    return reminder.kind === "before"
      ? `${String(reminder.minutes)}m`
      : CsvWriter.#dueCell(reminder.due);
  }

  /** The line for a section or task. */
  static #lineFor(row: CsvTask): readonly string[] {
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
      CsvWriter.#dueCell(fields.due),
      fields.deadline ?? "",
      fields.durationMinutes === null
        ? ""
        : `${String(fields.durationMinutes)}m`,
      fields.reminders
        .map((reminder) => CsvWriter.#reminderCell(reminder))
        .join("; "),
      String(fields.priority),
      fields.labels.join(", "),
      fields.assigneeName ?? "",
    ];
  }
}
