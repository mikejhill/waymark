/** @file The inverse of the parser: write a task as one line that parses back to the same task (P8). */

import { TimeOfDay, Dates, type PlainDate } from "../dates/index.ts";
import type { Due, Priority, Reminder } from "../model/index.ts";
import { Recurrence, type RecurrenceRule } from "../recurrence/index.ts";
import { type LineContext, type TokenKind } from "./claimed-words.ts";
import { TaskLineParser } from "./task-line.ts";

/** The task fields that have a text form. */
export interface LineFields {
  readonly title: string;
  readonly priority: Priority;
  readonly projectName: string | null;
  readonly sectionName: string | null;
  readonly labels: readonly string[];
  readonly assigneeName?: string | null | undefined;
  readonly due: Due | null;
  readonly deadline: string | null;
  readonly durationMinutes: number | null;
  readonly reminders: readonly Reminder[];
  readonly uncompletable: boolean;
}

/** Writes dates and repeating dates as phrases that the parser reads back. */
export class DateText {
  static readonly #months = [
    "jan",
    "feb",
    "mar",
    "apr",
    "may",
    "jun",
    "jul",
    "aug",
    "sep",
    "oct",
    "nov",
    "dec",
  ];
  static readonly #weekdays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

  /** Write a date as `jan 27 2027`, which the parser reads back without ambiguity. */
  static date(date: PlainDate): string {
    return `${DateText.#months[date.month - 1] ?? ""} ${String(date.day)} ${String(date.year)}`;
  }

  /** Write when a due repeats, without its time, start, or end: `every mon, fri`. */
  static recurrencePhrase(rule: RecurrenceRule, due: Due): string {
    const lead = rule.basis === "completion" ? "every!" : "every";
    return `${lead} ${DateText.#pattern(rule, Dates.parse(due.date))}`;
  }

  /**
   * Write a recurring due as `every mon, fri at 9am starting jan 5 2027 until jun 1 2027`. A date
   * that was moved off the pattern is written after where the pattern starts, or it would be read
   * as the first day of another repeat: `every mon starting jan 4 2027 due jan 7 2027`.
   */
  static recurrence(rule: RecurrenceRule, due: Due): string {
    const isMoved = DateText.#isMoved(rule, due.date);
    const start = isMoved ? rule.anchor : due.date;
    const parts = [
      DateText.recurrencePhrase(
        rule,
        isMoved && rule.basis === "schedule" ? { ...due, date: start } : due,
      ),
    ];
    if (due.time !== null) {
      parts.push(`at ${TimeOfDay.formatShort(TimeOfDay.parse(due.time))}`);
    }
    parts.push(`starting ${DateText.date(Dates.parse(start))}`);
    if (isMoved) {
      parts.push(`due ${DateText.date(Dates.parse(due.date))}`);
    }
    if (rule.until !== null) {
      parts.push(`until ${DateText.date(Dates.parse(rule.until))}`);
    }
    return parts.join(" ");
  }

  /** Whether a date is none that its repeat falls on. Hours are counted from the date itself. */
  static #isMoved(rule: RecurrenceRule, date: string): boolean {
    if (rule.frequency === "hour") {
      return rule.until !== null && date > rule.until;
    }
    const counted =
      rule.basis === "completion" ? { ...rule, anchor: date } : rule;
    return !new Recurrence(counted).isOccurrence(Dates.parse(date));
  }

  /** Write a due in its canonical text form. */
  static due(due: Due): string {
    if (due.recurrence !== null) {
      return DateText.recurrence(due.recurrence, due);
    }
    const date = DateText.date(Dates.parse(due.date));
    return due.time === null
      ? date
      : `${date} at ${TimeOfDay.formatShort(TimeOfDay.parse(due.time))}`;
  }

  /** Write an ordinal: 1st, 2nd, 3rd, 4th, 11th, 22nd. */
  static #ordinal(n: number): string {
    const teen = n % 100 >= 11 && n % 100 <= 13;
    const suffix = teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
    return `${String(n)}${suffix}`;
  }

  /** Write "1 day" or "3 days". */
  static #count(n: number, unit: string): string {
    return n === 1 ? unit : `${String(n)} ${unit}s`;
  }

  /** The distinct weekdays of a rule, in week order. */
  static #weekdaysOf(rule: RecurrenceRule): number[] {
    return [...new Set(rule.weekdays)].sort((a, b) => a - b);
  }

  /** Write the weekly part of a rule. */
  static #weeklyPattern(rule: RecurrenceRule): string {
    const days = DateText.#weekdaysOf(rule);
    if (days.length === 0) {
      return DateText.#count(rule.interval, "week");
    }
    const names = days.map((day) => DateText.#weekdays[day] ?? "").join(", ");
    if (rule.interval > 1) {
      return `${DateText.#count(rule.interval, "week")} on ${names}`;
    }
    if (days.join(",") === "1,2,3,4,5") {
      return "weekday";
    }
    return days.join(",") === "0,6" ? "weekend" : names;
  }

  /**
   * The days of the month a monthly rule names, or null when the due date implies them. A
   * rule anchored on the 31st names its day once a shorter month has moved the due date.
   */
  static #monthDaysText(
    rule: RecurrenceRule,
    anchor: PlainDate,
    due: PlainDate,
  ): string | null {
    if (rule.nthWeekday !== null) {
      const n =
        rule.nthWeekday.n === -1
          ? "last"
          : DateText.#ordinal(rule.nthWeekday.n);
      return `${n} ${DateText.#weekdays[rule.nthWeekday.weekday] ?? ""}`;
    }
    if (rule.monthDays.length === 0) {
      return anchor.day === due.day ? null : DateText.#ordinal(anchor.day);
    }
    return [...new Set(rule.monthDays)]
      .map((day) => (day === -1 ? "last day" : DateText.#ordinal(day)))
      .join(", ");
  }

  /** Write the monthly part of a rule. */
  static #monthlyPattern(
    rule: RecurrenceRule,
    anchor: PlainDate,
    due: PlainDate,
  ): string {
    const days = DateText.#monthDaysText(rule, anchor, due);
    if (days === null) {
      return DateText.#count(rule.interval, "month");
    }
    return rule.interval > 1
      ? `${DateText.#count(rule.interval, "month")} on the ${days}`
      : days;
  }

  /** Whether a yearly rule leaves its day of the year to the date it started on. */
  static #namesNoDay({ month, monthDays }: RecurrenceRule): boolean {
    return month === null && monthDays.length === 0;
  }

  /** Write the yearly part of a rule, taking the month and day the anchor implies. */
  static #yearlyPattern(
    rule: RecurrenceRule,
    anchor: PlainDate,
    due: PlainDate,
  ): string {
    const month = rule.month ?? anchor.month;
    const day = rule.monthDays[0] ?? anchor.day;
    const implied =
      DateText.#namesNoDay(rule) && due.month === month && due.day === day;
    const years = DateText.#count(rule.interval, "year");
    // From completion, a year counts from the day it is done, and no day of the year is fixed.
    if (implied && (rule.interval > 1 || rule.basis === "completion")) {
      return years;
    }
    const date = `${DateText.#months[month - 1] ?? ""} ${String(day)}`;
    return rule.interval === 1 ? date : `${years} on ${date}`;
  }

  /** Write the pattern part of a rule: `3 days`, `mon, fri`, `2nd tue`, `jan 27`. */
  static #pattern(rule: RecurrenceRule, due: PlainDate): string {
    // A rule repeating from completion restarts from the day it is done, so the due date says it all.
    const anchor = rule.basis === "completion" ? due : Dates.parse(rule.anchor);
    switch (rule.frequency) {
      case "hour":
        return DateText.#count(rule.interval, "hour");
      case "day":
        return DateText.#count(rule.interval, "day");
      case "week":
        return DateText.#weeklyPattern(rule);
      case "month":
        return DateText.#monthlyPattern(rule, anchor, due);
      case "year":
        return DateText.#yearlyPattern(rule, anchor, due);
    }
  }
}

/** How a line writes its dates. */
export interface DateWording {
  /** A due date, and the time of a reminder. */
  readonly due: (due: Due) => string;
  /** A day, such as a deadline. */
  readonly date: (date: string) => string;
}

/** Writes a task as a line that the parser reads back as the same task. */
export class TaskLineText {
  /** Write a duration as `for 45m`, `for 2h`, or `for 1h30m`. */
  static duration(minutes: number): string {
    return `for ${TaskLineText.#minutes(minutes)}`;
  }

  /** Write a reminder as `!30m` or `!jan 5 2027 at 9am`. */
  static reminder(
    reminder: Reminder,
    writeDue: (due: Due) => string = (due) => DateText.due(due),
  ): string {
    return reminder.kind === "before"
      ? `!${TaskLineText.#minutes(reminder.minutes)}`
      : `!${writeDue(reminder.due)}`;
  }

  /**
   * Escape title words the parser would otherwise read as tokens, so the title survives a round
   * trip. With `kinds`, words that make other tokens are left to be read.
   */
  static escapeTitle(
    title: string,
    context: LineContext,
    kinds?: ReadonlySet<TokenKind>,
  ): string {
    // The parser drops one backslash from the start of a word, so one that belongs there is doubled.
    const kept = title.replace(/(^|\s)\\(?=\S)/g, "$1\\\\");
    let escaped = kept.startsWith("* ") ? `\\${kept}` : kept;
    for (let attempt = 0; attempt < 20; attempt++) {
      const token = TaskLineParser.parse(escaped, context).tokens.find(
        ({ kind }) => kinds?.has(kind) ?? true,
      );
      if (token === undefined) {
        return escaped;
      }
      escaped = `${escaped.slice(0, token.start)}\\${escaped.slice(token.start)}`;
    }
    return escaped;
  }

  /**
   * Write a task as one line. With a context, title words that would parse as tokens are
   * escaped with a backslash so the line parses back to the same task.
   */
  static format(
    fields: LineFields,
    context?: LineContext,
    wording?: DateWording,
  ): string {
    const { due, date } = wording ?? TaskLineText.#usualWording(context);
    const parts: string[] = [];
    if (fields.uncompletable) {
      parts.push("*");
    }
    parts.push(
      context === undefined
        ? fields.title
        : TaskLineText.escapeTitle(fields.title, context),
    );
    if (fields.due !== null) {
      parts.push(due(fields.due));
    }
    if (fields.deadline !== null) {
      parts.push(`{${date(fields.deadline)}}`);
    }
    if (fields.durationMinutes !== null) {
      parts.push(TaskLineText.duration(fields.durationMinutes));
    }
    parts.push(
      ...fields.reminders.map((reminder) =>
        // Reminders keep the full date unless the line has its own wording.
        TaskLineText.reminder(reminder, wording?.due),
      ),
    );
    if (fields.priority !== 4) {
      parts.push(`p${String(fields.priority)}`);
    }
    parts.push(
      ...TaskLineText.#named("#", fields.projectName),
      ...TaskLineText.#named("/", fields.sectionName),
      ...TaskLineText.#named("+", fields.assigneeName ?? null),
      ...fields.labels.map((label) => `@${label}`),
    );
    return parts.join(" ");
  }

  /**
   * The phrase the user typed when it still means the same date and time today ("tomorrow 9am"),
   * otherwise the canonical absolute form, so the line keeps meaning the same thing (P8).
   */
  static #dueText(due: Due, context: LineContext): string {
    if (due.recurrence !== null || due.text.trim() === "") {
      return DateText.due(due);
    }
    const again = TaskLineParser.parse(due.text, {
      ...context,
      projects: [],
      sections: new Map(),
      people: undefined,
      disabled: [],
    });
    const same =
      again.title === "" &&
      again.tokens.length === 1 &&
      again.due?.date === due.date &&
      again.due.time === due.time;
    return same ? due.text : DateText.due(due);
  }

  /** Write minutes as `45m`, `2h`, or `1h30m`. */
  static #minutes(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) {
      return `${String(rest)}m`;
    }
    return rest === 0
      ? `${String(hours)}h`
      : `${String(hours)}h${String(rest)}m`;
  }

  /** A name after its sigil, or nothing. */
  static #named(sigil: string, name: string | null): string[] {
    return name === null ? [] : [`${sigil}${name}`];
  }

  /** The usual wording: what the user typed while it still means the same, or the full date. */
  static #usualWording(context: LineContext | undefined): DateWording {
    return {
      due: (due) =>
        context === undefined
          ? DateText.due(due)
          : TaskLineText.#dueText(due, context),
      date: (date) => DateText.date(Dates.parse(date)),
    };
  }
}
