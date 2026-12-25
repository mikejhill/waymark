/** @file Fields of a new task as the words of its line, the shortest that say it (P1, P8). */

import {
  addDays,
  formatDateText,
  formatDue,
  formatDuration,
  formatIsoDate,
  formatReminder,
  formatTimeShort,
  parseIsoDate,
  parseTaskLine,
  parseTime,
  recurrencePhrase,
  type Due,
  type LineContext,
  type Reminder,
  type Task,
  type TokenKind,
} from "@waymark/core";
import { localDate, membersOf, type ActionContext } from "@waymark/sync";

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/** The ways to write a day, the shortest first. */
function dayWords(date: string, today: string): readonly string[] {
  const from = parseIsoDate(today);
  const near = Array.from({ length: 7 }, (_, days) =>
    formatIsoDate(addDays(from, days)),
  ).indexOf(date);
  const day = parseIsoDate(date);
  const weekday = new Date(
    Date.UTC(day.year, day.month - 1, day.day),
  ).getUTCDay();
  const full = formatDateText(day);
  return [
    ...(near === 0 ? ["today"] : []),
    ...(near === 1 ? ["tomorrow"] : []),
    ...(near > 1 ? [WEEKDAYS[weekday] ?? full] : []),
    full.replace(/ \d+$/, ""),
    full,
  ];
}

/** The ways to write when it is planned, the shortest first, and what was typed before all. */
function dueWords(due: Due, today: string): readonly string[] {
  const time =
    due.time === null ? "" : ` ${formatTimeShort(parseTime(due.time))}`;
  const phrases =
    due.recurrence === null
      ? dayWords(due.date, today)
      : [recurrencePhrase(due.recurrence, due)];
  return [
    // A day from the calendar has its date as its text, which says less than "tomorrow".
    ...(/^(\d{4}-\d\d-\d\d.*)?$/.test(due.text.trim())
      ? []
      : [due.text.trim()]),
    ...phrases.map((phrase) => `${phrase}${time}`),
    formatDue(due),
  ];
}

/** The shortest words that mean a date and time, read on their own. */
function sayDue(due: Due, context: LineContext, today: string): string {
  const alone: LineContext = {
    ...context,
    projects: [],
    sections: new Map(),
    people: undefined,
    disabled: [],
  };
  const words = dueWords(due, today);
  return (
    words.find((each) => {
      const read = parseTaskLine(each, alone);
      return (
        read.title === "" &&
        read.durationMinutes === null &&
        read.due !== null &&
        formatDue(read.due) === formatDue(due)
      );
    }) ?? formatDue(due)
  );
}

/** Write a reminder the same way. */
export function sayReminder(
  reminder: Reminder,
  context: LineContext,
  today: string,
): string {
  return formatReminder(reminder, (due) => sayDue(due, context, today));
}

/** The words that say each part of a task; a part it says nothing of has none. */
export function wordsFor(
  { state, now }: Pick<ActionContext, "state" | "now">,
  task: Task,
  context: LineContext,
): Readonly<Record<TokenKind, readonly string[]>> {
  const today = formatIsoDate(localDate(state, now));
  const { due, deadline, durationMinutes, sectionId, assigneeId } = task;
  const said = (sign: string, name: string | undefined): readonly string[] =>
    name === undefined ? [] : [`${sign}${name}`];
  const person = membersOf(state, task.projectId).find(
    ({ userId }) => userId === assigneeId,
  )?.name;
  return {
    project: said("#", state.project.get(task.projectId)?.name),
    section: said("/", state.section.get(sectionId ?? "")?.name),
    assignee: said("+", person),
    priority: task.priority === 4 ? [] : [`p${String(task.priority)}`],
    due: due === null ? [] : [sayDue(due, context, today)],
    duration: durationMinutes === null ? [] : [formatDuration(durationMinutes)],
    deadline:
      deadline === null
        ? []
        : [`{${sayDue(dueOnly(deadline), context, today)}}`],
    reminder: (task.reminders ?? []).map((each) =>
      sayReminder(each, context, today),
    ),
    label: task.labels.map((name) => `@${name}`),
    uncompletable: [],
  };
}

/** A day as a date to be written. */
function dueOnly(date: string): Due {
  return { text: "", date, time: null, recurrence: null };
}
