/** @file Changing one field of a task at a time, as the panel and the bulk bar do (P8). */

import {
  OrderKeys,
  TimeOfDay,
  Dates,
  TaskLineParser,
  type Due,
  type PlainDate,
  type Priority,
  type Project,
  type RecurrenceRule,
  type Reminder,
  type Section,
  type Task,
} from "@waymark/core";
import {
  type ActionContext,
  type Command,
  LabelNames,
  ReadingContexts,
  Placing,
  TaskActions,
  type WorkspaceState,
} from "@waymark/sync";

import type { DateText } from "./date-text.ts";
import { dueOn } from "./moves.ts";
import { repeating } from "./repeats.ts";
import { acceptsTasks } from "./views.ts";

/** What was picked for a date: a day, everything a phrase says, a time, how it repeats, or no date at all. */
export type DateChange =
  | { readonly kind: "day"; readonly date: string }
  | { readonly kind: "due"; readonly due: Due }
  | { readonly kind: "time"; readonly time: string | null }
  | {
      readonly kind: "repeat";
      readonly rule: RecurrenceRule | null;
      /** The day it starts, where there is no date yet. */
      readonly today: PlainDate;
    }
  | { readonly kind: "none" };

/** Every priority, the most urgent first. */
export const PRIORITIES: readonly Priority[] = [1, 2, 3, 4];

/** How long a task can be said to take, in minutes. */
export const DURATIONS: readonly number[] = [
  5, 10, 15, 30, 45, 60, 90, 120, 180, 240, 480,
];

/** How long before a task is due a reminder can be, in minutes. */
export const REMIND_BEFORE: readonly number[] = [10, 30, 60, 120, 1440];

/** The date a phrase such as "fri 9am" or "every monday" names, or null when it is not one. */
export function dueFromPhrase(
  context: ActionContext,
  phrase: string,
): Due | null {
  const draft = TaskLineParser.parse(
    `task ${phrase.trim()}`,
    new ReadingContexts(context.state).forLine(context.now),
  );
  return draft.title === "task" && draft.tokens.length === 1 ? draft.due : null;
}

/** Commands changing when a task is due. A new day keeps the time and the repeat. */
export function changeDue(
  context: ActionContext,
  task: Task,
  change: DateChange,
): Command[] {
  switch (change.kind) {
    case "day":
      return dueOn(context, task, change.date);
    case "due":
      return new TaskActions(context).update(task, { due: change.due });
    case "time":
      return task.due === null
        ? []
        : new TaskActions(context).update(task, {
            due: { ...task.due, time: change.time, text: "" },
          });
    case "repeat":
      return new TaskActions(context).update(task, {
        due: repeating(task.due, change.rule, change.today),
      });
    case "none":
      return new TaskActions(context).update(task, { due: null });
  }
}

/** Commands changing a task's deadline, which is a day without a time. */
export function changeDeadline(
  context: ActionContext,
  task: Task,
  change: DateChange,
): Command[] {
  switch (change.kind) {
    case "day":
      return new TaskActions(context).update(task, { deadline: change.date });
    case "due":
      return new TaskActions(context).update(task, {
        deadline: change.due.date,
      });
    case "time":
    case "repeat":
      return [];
    case "none":
      return new TaskActions(context).update(task, { deadline: null });
  }
}

/** A label's name from what was typed, or null when it cannot be one. */
export function labelName(typed: string): string | null {
  const name = typed.trim().replace(/^@/, "");
  return /^[^\s@#]+$/.test(name) ? name : null;
}

/** Commands adding a label to a task, or taking it off. */
export function toggleLabel(
  context: ActionContext,
  task: Task,
  name: string,
): Command[] {
  const lower = name.toLowerCase();
  const rest = task.labels.filter((label) => label.toLowerCase() !== lower);
  if (rest.length < task.labels.length) {
    return new TaskActions(context).update(task, { labels: rest });
  }
  const made = new LabelNames(context).ensure([name]);
  return [
    ...made.commands,
    ...new TaskActions(context).update(task, {
      labels: [...rest, ...made.names],
    }),
  ];
}

/** Commands putting a task last in a section of its project, or in none. */
export function moveToSection(
  context: ActionContext,
  task: Task,
  sectionId: string | null,
): Command[] {
  const { projectId } = task;
  return task.sectionId === sectionId
    ? []
    : new Placing(context).placeAt(
        task,
        { projectId, sectionId, parentId: null },
        null,
      );
}

/** The projects a task can be put in, with the Inbox first. */
export function projectChoices(state: WorkspaceState): Project[] {
  return [...state.project.values()]
    .filter(
      (project) =>
        project.deletedAt === null && acceptsTasks(state, project.id),
    )
    .sort(
      (a, b) =>
        Number(b.isInbox) - Number(a.isInbox) ||
        OrderKeys.compare(a.order, b.order),
    );
}

/** A project's live sections, in order. */
export function sectionChoices(
  state: WorkspaceState,
  projectId: string,
): Section[] {
  return [...state.section.values()]
    .filter(
      (section) =>
        section.projectId === projectId && section.deletedAt === null,
    )
    .sort((a, b) => OrderKeys.compare(a.order, b.order));
}

/** A length of time in words: "45 minutes", "1 hour 30 minutes", or "1 day". */
export function lengthText(minutes: number): string {
  const part = (count: number, unit: string): string =>
    count === 0 ? "" : `${String(count)} ${unit}${count === 1 ? "" : "s"}`;
  if (minutes > 0 && minutes % 1440 === 0) {
    return part(minutes / 1440, "day");
  }
  const text = `${part(Math.floor(minutes / 60), "hour")} ${part(minutes % 60, "minute")}`;
  return text.trim() === "" ? "0 minutes" : text.trim();
}

/** When a reminder comes: "30 minutes before", or "Fri, Dec 18, 9am". */
export function reminderText(reminder: Reminder, dates: DateText): string {
  if (reminder.kind === "before") {
    return reminder.minutes === 0
      ? "When it starts"
      : `${lengthText(reminder.minutes)} before`;
  }
  const { date, time, recurrence } = reminder.due;
  const day = dates.weekday(Dates.parse(date));
  const at =
    time === null ? "" : `, ${TimeOfDay.formatShort(TimeOfDay.parse(time))}`;
  return `${day}${at}${recurrence === null ? "" : " ↻"}`;
}
