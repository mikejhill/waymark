/** @file Fields of a new task as the words of its line, the shortest that say it (P1, P8). */

import {
  Dates,
  DateText,
  TaskLineParser,
  TaskLineText,
  TimeOfDay,
  type Due,
  type LineContext,
  type Reminder,
  type Task,
  type TokenKind,
} from "@waymark/core";
import { Access, ReadingContexts, type ActionContext } from "@waymark/sync";

/** Says a task in the words it could be typed in. */
export class TaskWords {
  static readonly #weekdays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

  /** The words that say each part of a task; a part it says nothing of has none. */
  static of(
    { state, now }: Pick<ActionContext, "state" | "now">,
    task: Task,
    context: LineContext,
  ): Readonly<Record<TokenKind, readonly string[]>> {
    const today = Dates.format(new ReadingContexts(state).localDate(now));
    const { due, deadline, durationMinutes, sectionId, assigneeId } = task;
    const said = (sign: string, name: string | undefined): readonly string[] =>
      name === undefined ? [] : [`${sign}${name}`];
    const person = new Access(state)
      .membersOf(task.projectId)
      .find(({ userId }) => userId === assigneeId)?.name;
    return {
      project: said("#", state.project.get(task.projectId)?.name),
      section: said("/", state.section.get(sectionId ?? "")?.name),
      assignee: said("+", person),
      priority: task.priority === 4 ? [] : [`p${String(task.priority)}`],
      due: due === null ? [] : [TaskWords.#sayDue(due, context, today)],
      duration:
        durationMinutes === null
          ? []
          : [TaskLineText.duration(durationMinutes)],
      deadline:
        deadline === null
          ? []
          : [
              `{${TaskWords.#sayDue(TaskWords.#dueOnly(deadline), context, today)}}`,
            ],
      reminder: (task.reminders ?? []).map((each) =>
        TaskWords.#sayReminder(each, context, today),
      ),
      label: task.labels.map((name) => `@${name}`),
      uncompletable: [],
    };
  }

  /** The ways to write a day, the shortest first. */
  static #dayWords(date: string, today: string): readonly string[] {
    const from = Dates.parse(today);
    const near = Array.from({ length: 7 }, (_, days) =>
      Dates.format(Dates.addDays(from, days)),
    ).indexOf(date);
    const day = Dates.parse(date);
    const weekday = new Date(
      Date.UTC(day.year, day.month - 1, day.day),
    ).getUTCDay();
    const full = DateText.date(day);
    return [
      ...(near === 0 ? ["today"] : []),
      ...(near === 1 ? ["tomorrow"] : []),
      ...(near > 1 ? [TaskWords.#weekdays[weekday] ?? full] : []),
      full.replace(/ \d+$/, ""),
      full,
    ];
  }

  /** The ways to write when it is planned, the shortest first, and what was typed before all. */
  static #dueWords(due: Due, today: string): readonly string[] {
    const time =
      due.time === null
        ? ""
        : ` ${TimeOfDay.formatShort(TimeOfDay.parse(due.time))}`;
    const phrases =
      due.recurrence === null
        ? TaskWords.#dayWords(due.date, today)
        : [DateText.recurrencePhrase(due.recurrence, due)];
    return [
      // A day from the calendar has its date as its text, which says less than "tomorrow".
      ...(/^(\d{4}-\d\d-\d\d.*)?$/.test(due.text.trim())
        ? []
        : [due.text.trim()]),
      ...phrases.map((phrase) => `${phrase}${time}`),
      DateText.due(due),
    ];
  }

  /** The shortest words that mean a date and time, read on their own. */
  static #sayDue(due: Due, context: LineContext, today: string): string {
    const alone: LineContext = {
      ...context,
      projects: [],
      sections: new Map(),
      people: undefined,
      disabled: [],
    };
    const words = TaskWords.#dueWords(due, today);
    return (
      words.find((each) => {
        const read = TaskLineParser.parse(each, alone);
        return (
          read.title === "" &&
          read.durationMinutes === null &&
          read.due !== null &&
          DateText.due(read.due) === DateText.due(due)
        );
      }) ?? DateText.due(due)
    );
  }

  /** Write a reminder the same way. */
  static #sayReminder(
    reminder: Reminder,
    context: LineContext,
    today: string,
  ): string {
    return TaskLineText.reminder(reminder, (due) =>
      TaskWords.#sayDue(due, context, today),
    );
  }

  /** A day as a date to be written. */
  static #dueOnly(date: string): Due {
    return { text: "", date, time: null, recurrence: null };
  }
}
