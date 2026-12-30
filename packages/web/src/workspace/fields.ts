/** @file Changing one field of a task at a time, as the panel and the bulk bar do (P8). */

import {
  Comparison,
  Dates,
  OrderKeys,
  TaskLineParser,
  TimeOfDay,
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
  LabelNames,
  Placing,
  ReadingContexts,
  TaskActions,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import type { DateText } from "./date-text.ts";
import { DropActions } from "./drop-actions.ts";
import { RepeatRules } from "./repeats.ts";
import { ViewContents } from "./view-contents.ts";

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

/** Changes a task's fields. */
export class FieldActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** A label's name from what was typed, or null when it cannot be one. */
  static labelName(typed: string): string | null {
    const name = typed.trim().replace(/^@/, "");
    return /^[^\s@#]+$/.test(name) ? name : null;
  }

  /** The date a phrase such as "fri 9am" or "every monday" names, or null when it is not one. */
  dueFromPhrase(phrase: string): Due | null {
    const draft = TaskLineParser.parse(
      `task ${phrase.trim()}`,
      new ReadingContexts(this.#context.state).forLine(this.#context.now),
    );
    return draft.title === "task" && draft.tokens.length === 1
      ? draft.due
      : null;
  }

  /** Commands changing when a task is due. A new day keeps the time and the repeat. */
  changeDue(task: Task, change: DateChange): Command[] {
    switch (change.kind) {
      case "day":
        return new DropActions(this.#context).dueOn(task, change.date);
      case "due":
        return new TaskActions(this.#context).update(task, { due: change.due });
      case "time":
        return task.due === null
          ? []
          : new TaskActions(this.#context).update(task, {
              due: { ...task.due, time: change.time, text: "" },
            });
      case "repeat":
        return new TaskActions(this.#context).update(task, {
          due: RepeatRules.repeating(task.due, change.rule, change.today),
        });
      case "none":
        return new TaskActions(this.#context).update(task, { due: null });
    }
  }

  /** Commands changing a task's deadline, which is a day without a time. */
  changeDeadline(task: Task, change: DateChange): Command[] {
    switch (change.kind) {
      case "day":
        return new TaskActions(this.#context).update(task, {
          deadline: change.date,
        });
      case "due":
        return new TaskActions(this.#context).update(task, {
          deadline: change.due.date,
        });
      case "time":
      case "repeat":
        return [];
      case "none":
        return new TaskActions(this.#context).update(task, { deadline: null });
    }
  }

  /** Commands adding a label to a task, or taking it off. */
  toggleLabel(task: Task, name: string): Command[] {
    const lower = name.toLowerCase();
    const rest = task.labels.filter((label) => label.toLowerCase() !== lower);
    if (rest.length < task.labels.length) {
      return new TaskActions(this.#context).update(task, { labels: rest });
    }
    const made = new LabelNames(this.#context).ensure([name]);
    return [
      ...made.commands,
      ...new TaskActions(this.#context).update(task, {
        labels: [...rest, ...made.names],
      }),
    ];
  }

  /** Commands putting a task last in a section of its project, or in none. */
  moveToSection(task: Task, sectionId: string | null): Command[] {
    const { projectId } = task;
    return task.sectionId === sectionId
      ? []
      : new Placing(this.#context).placeAt(
          task,
          { projectId, sectionId, parentId: null },
          null,
        );
  }
}

/** What a task's fields can be set to, and how that is written. */
export class FieldChoices {
  /** Every priority, the most urgent first. */
  static readonly priorities: readonly Priority[] = [1, 2, 3, 4];
  /** How long a task can be said to take, in minutes. */
  static readonly durations: readonly number[] = [
    5, 10, 15, 30, 45, 60, 90, 120, 180, 240, 480,
  ];
  /** How long before a task is due a reminder can be, in minutes. */
  static readonly remindBefore: readonly number[] = [10, 30, 60, 120, 1440];

  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** A length of time in words: "45 minutes", "1 hour 30 minutes", or "1 day". */
  static lengthText(minutes: number): string {
    const part = (count: number, unit: string): string =>
      count === 0 ? "" : `${String(count)} ${unit}${count === 1 ? "" : "s"}`;
    if (minutes > 0 && minutes % 1440 === 0) {
      return part(minutes / 1440, "day");
    }
    const text = `${part(Math.floor(minutes / 60), "hour")} ${part(minutes % 60, "minute")}`;
    return text.trim() === "" ? "0 minutes" : text.trim();
  }

  /** An amount of work, never in days: "3h 30m", or "45m". */
  static workText(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return [
      ...(hours === 0 ? [] : [`${String(hours)}h`]),
      ...(rest === 0 ? [] : [`${String(rest)}m`]),
    ].join(" ");
  }

  /** When a reminder comes: "30 minutes before", or "Fri, Dec 18, 9am". */
  static reminderText(reminder: Reminder, dates: DateText): string {
    if (reminder.kind === "before") {
      return reminder.minutes === 0
        ? "When it starts"
        : `${FieldChoices.lengthText(reminder.minutes)} before`;
    }
    const { date, time, recurrence } = reminder.due;
    const day = dates.weekday(Dates.parse(date));
    const at =
      time === null ? "" : `, ${TimeOfDay.formatShort(TimeOfDay.parse(time))}`;
    return `${day}${at}${recurrence === null ? "" : " ↻"}`;
  }

  /** The projects a task can be put in, with the Inbox first. */
  projects(): Project[] {
    return [...this.#state.project.values()]
      .filter(
        (project) =>
          project.deletedAt === null &&
          new ViewContents(this.#state).areTakenBy(project.id),
      )
      .sort((a, b) =>
        Comparison.first(
          Number(b.isInbox) - Number(a.isInbox),
          OrderKeys.compare(a.order, b.order),
        ),
      );
  }

  /** A project's live sections, in order. */
  sections(projectId: string): Section[] {
    return [...this.#state.section.values()]
      .filter(
        (section) =>
          section.projectId === projectId && section.deletedAt === null,
      )
      .sort((a, b) => OrderKeys.compare(a.order, b.order));
  }
}
