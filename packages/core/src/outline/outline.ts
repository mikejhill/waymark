/** @file Lists as rows, and templates, whose dates count from the day they are used. */

import {
  daysBetween,
  formatTimeShort,
  parseIsoDate,
  parseTime,
  type PlainDate,
} from "../dates/index.js";
import {
  formatTaskLine,
  parseTaskLine,
  recurrencePhrase,
  type LineContext,
  type LineFields,
  type TaskDraft,
} from "../grammar/index.js";
import type { Due, TemplateRow } from "../model/index.js";

/** A row of a list that is about to become a section or a task. */
export type OutlineRow =
  | { readonly kind: "section"; readonly name: string }
  | {
      readonly kind: "task";
      /** How many tasks it is inside. */
      readonly depth: number;
      readonly draft: TaskDraft;
      readonly description: string;
    };

/**
 * What a template's lines are read in: the day it starts stands for today. It knows no
 * projects or people, so a template reads the same in every workspace.
 */
export function templateContext(start: PlainDate): LineContext {
  return {
    today: start,
    nowMinutes: 0,
    dateOrder: "mdy",
    weekStart: 1,
    projects: [],
    sections: new Map(),
  };
}

/** A date counted from the start: `today`, `tomorrow`, or `in 5 days`. Earlier dates become the start. */
function countedFrom(start: PlainDate, date: string): string {
  const days = daysBetween(start, parseIsoDate(date));
  if (days <= 0) {
    return "today";
  }
  return days === 1 ? "tomorrow" : `in ${String(days)} days`;
}

/** A due counted from the start. A repeating one starts over, so only its end is counted. */
function dueFrom(start: PlainDate, due: Due): string {
  const { recurrence, time } = due;
  const at = time === null ? "" : ` at ${formatTimeShort(parseTime(time))}`;
  if (recurrence === null) {
    return `${countedFrom(start, due.date)}${at}`;
  }
  const until =
    recurrence.until === null
      ? ""
      : ` until ${countedFrom(start, recurrence.until)}`;
  return `${recurrencePhrase(recurrence, due)}${at}${until}`;
}

/** Write a task as a template line. Who it was given to stays behind. */
export function templateLine(fields: LineFields, start: PlainDate): string {
  return formatTaskLine(
    { ...fields, projectName: null, sectionName: null, assigneeName: null },
    templateContext(start),
    {
      due: (due) => dueFrom(start, due),
      date: (date) => countedFrom(start, date),
    },
  );
}

/** A template's rows with their dates counted from the day it starts. */
export function templateRows(
  rows: readonly TemplateRow[],
  start: PlainDate,
): OutlineRow[] {
  const context = templateContext(start);
  return rows.map((row) =>
    row.kind === "section"
      ? row
      : {
          kind: "task",
          depth: row.depth,
          draft: parseTaskLine(row.line, context),
          description: row.description,
        },
  );
}
