/** @file What each field of a task is for, in a sentence, and the key that goes to it or the words that set it. */

/** A field of a task that has a control of its own. */
export type TaskField =
  | "title"
  | "description"
  | "project"
  | "section"
  | "parent"
  | "priority"
  | "assignee"
  | "labels"
  | "due"
  | "deadline"
  | "reminders";

/** A field's purpose, and its key when it has one. */
interface FieldHelp {
  readonly hint: string;
  readonly key?: string;
  /** What to type for it in a task line. */
  readonly typed?: string;
}

/** What helps with typing each field. */
export class FieldTips {
  /** Every field's purpose. */
  static readonly #help: Readonly<Record<TaskField, FieldHelp>> = {
    title: { hint: "The name of the task.", key: "Enter" },
    description: { hint: "Notes, links, and other details." },
    project: {
      hint: "The project the task is in.",
      key: "P",
      typed: "#project",
    },
    section: {
      hint: "The section the task is in.",
      key: "S",
      typed: "/section",
    },
    parent: { hint: "The task this is a sub-task of." },
    priority: {
      hint: "1 is the highest and 4 is the default.",
      key: "1 – 4",
      typed: "p1 to p4",
    },
    assignee: {
      hint: "Who the task is assigned to.",
      key: "A",
      typed: "+name",
    },
    labels: {
      hint: "Group tasks across projects, such as errands.",
      key: "L",
      typed: "@label",
    },
    due: {
      hint: "The day you plan to do it, with a time, duration, or repeat if you like.",
      key: "D",
      typed: "fri 9am or every monday",
    },
    deadline: {
      hint: "The day it has to be done by.",
      key: "Shift D",
      typed: "{fri}",
    },
    reminders: {
      hint: "When to remind you.",
      key: "R",
      typed: "!30m or !fri 9am",
    },
  };

  /** A short example of what to type for a field of a new task: "fri 9am". */
  static typingExample(field: TaskField): string {
    return (
      FieldTips.#help[field].typed?.split(" or ")[0]?.split(" to ")[0] ?? ""
    );
  }

  /** What a field's tooltip says: its purpose, then its key. */
  static of(field: TaskField): string {
    const { hint, key } = FieldTips.#help[field];
    return key === undefined ? hint : `${hint} Key: ${key}`;
  }

  /** What the tooltip of a new task's field says: its purpose, then what to type for it. */
  static typingTip(field: TaskField): string {
    const { hint, typed } = FieldTips.#help[field];
    return typed === undefined ? hint : `${hint} Type: ${typed}`;
  }
}
