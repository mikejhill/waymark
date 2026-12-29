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
    title: { hint: "What needs doing.", key: "Enter" },
    description: { hint: "Notes, links, or anything else worth keeping." },
    project: {
      hint: "The list this task belongs to.",
      key: "P",
      typed: "#project",
    },
    section: {
      hint: "The part of the project it is listed in.",
      key: "S",
      typed: "/section",
    },
    parent: { hint: "The task this is one step of." },
    priority: {
      hint: "How much it matters. 1 is the highest, 4 the usual.",
      key: "1 – 4",
      typed: "p1 to p4",
    },
    assignee: { hint: "Who does it.", key: "A", typed: "+name" },
    labels: {
      hint: "Words that group tasks across projects, such as errands.",
      key: "L",
      typed: "@label",
    },
    due: {
      hint: "When you plan to do it, for how long, and whether it repeats.",
      key: "D",
      typed: "fri 9am or every monday",
    },
    deadline: {
      hint: "The last day it can be done, whenever you plan to do it.",
      key: "Shift D",
      typed: "{fri}",
    },
    reminders: {
      hint: "When Waymark tells you about it.",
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
