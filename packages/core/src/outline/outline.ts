/** @file Lists as rows, and templates, whose dates count from the day they are used. */

import { Dates, TimeOfDay, type PlainDate } from "../dates/index.ts";
import {
  TaskLineText,
  TaskLineParser,
  DateText,
  type LineContext,
  type LineFields,
  type TaskDraft,
} from "../grammar/index.ts";
import type { Due, TemplateRow } from "../model/index.ts";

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

/** Turns lists into templates, whose dates count from their first day. */
export class Templates {
  /**
   * What a template's lines are read in: the day it starts stands for today. It knows no
   * projects or people, so a template reads the same in every workspace.
   */
  static context(start: PlainDate): LineContext {
    return {
      today: start,
      nowMinutes: 0,
      dateOrder: "mdy",
      weekStart: 1,
      projects: [],
      sections: new Map(),
    };
  }

  /** Write a task as a template line. Who it was given to stays behind. */
  static line(fields: LineFields, start: PlainDate): string {
    return TaskLineText.format(
      { ...fields, projectName: null, sectionName: null, assigneeName: null },
      Templates.context(start),
      {
        due: (due) => Templates.#dueFrom(start, due),
        date: (date) => Templates.#countedFrom(start, date),
      },
    );
  }

  /** A template's rows with their dates counted from the day it starts. */
  static rows(rows: readonly TemplateRow[], start: PlainDate): OutlineRow[] {
    const context = Templates.context(start);
    return rows.map((row) =>
      row.kind === "section"
        ? row
        : {
            kind: "task",
            depth: row.depth,
            draft: TaskLineParser.parse(row.line, context),
            description: row.description,
          },
    );
  }

  /** A date counted from the start: `today`, `tomorrow`, or `in 5 days`. Earlier dates become the start. */
  static #countedFrom(start: PlainDate, date: string): string {
    const days = Dates.daysBetween(start, Dates.parse(date));
    if (days <= 0) {
      return "today";
    }
    return days === 1 ? "tomorrow" : `in ${String(days)} days`;
  }

  /** A due counted from the start. A repeating one starts over, so only its end is counted. */
  static #dueFrom(start: PlainDate, due: Due): string {
    const { recurrence, time } = due;
    const at =
      time === null
        ? ""
        : ` at ${TimeOfDay.formatShort(TimeOfDay.parse(time))}`;
    if (recurrence === null) {
      return `${Templates.#countedFrom(start, due.date)}${at}`;
    }
    const until =
      recurrence.until === null
        ? ""
        : ` until ${Templates.#countedFrom(start, recurrence.until)}`;
    return `${DateText.recurrencePhrase(recurrence, due)}${at}${until}`;
  }
}
