/** @file What each field of a task is for, in a sentence, and the key that goes to it. */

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
  | "reminders"
  | "duration";

/** A field's purpose, and its key when it has one. */
interface FieldHelp {
  readonly hint: string;
  readonly key?: string;
}

/** Every field's purpose. */
const FIELD_HELP: Readonly<Record<TaskField, FieldHelp>> = {
  title: { hint: "What needs doing.", key: "E" },
  description: { hint: "Notes, links, or anything else worth keeping." },
  project: { hint: "The list this task belongs to.", key: "P" },
  section: { hint: "The part of the project it is listed in.", key: "S" },
  parent: { hint: "The task this is one step of." },
  priority: {
    hint: "How much it matters. 1 is the highest, 4 the usual.",
    key: "1 – 4",
  },
  assignee: { hint: "Who does it.", key: "A" },
  labels: {
    hint: "Words that group tasks across projects, such as errands.",
    key: "L",
  },
  due: { hint: "The day you plan to do it.", key: "D" },
  deadline: {
    hint: "The last day it can be done, whenever you plan to do it.",
    key: "Shift D",
  },
  reminders: { hint: "When Waymark tells you about it.", key: "R" },
  duration: { hint: "How long it takes, which a calendar shows." },
};

/** What a field's tooltip says: its purpose, then its key. */
export function fieldTip(field: TaskField): string {
  const { hint, key } = FIELD_HELP[field];
  return key === undefined ? hint : `${hint} Key: ${key}`;
}
