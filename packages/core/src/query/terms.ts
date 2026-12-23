/** @file Filter terms: each term is compiled to a test when the query is parsed. */

import {
  compareDates,
  formatIsoDate,
  parseIsoDate,
  parseTime,
  type PlainDate,
  type TimeZone,
} from "../dates/index.js";
import type { Priority, Project, Section, Task } from "../model/index.js";

/** What evaluation needs besides the task: the current date and the entities tasks refer to by id. */
export interface QueryContext {
  readonly today: PlainDate;
  /** Where the account is, which decides the day a task was created on. */
  readonly zone: TimeZone;
  readonly projects: ReadonlyMap<string, Project>;
  readonly sections: ReadonlyMap<string, Section>;
  /** The names of teams, by id. */
  readonly teams?: ReadonlyMap<string, string> | undefined;
  /** Whose tasks these are, for `+me` and `mine`. */
  readonly userId?: string | undefined;
  /** The names of people who share projects, by user id. */
  readonly people?: ReadonlyMap<string, string> | undefined;
  /** The text of each task's comments, by task id, for `search:`. */
  readonly comments?: ReadonlyMap<string, string> | undefined;
}

/** A date comparison: on the date, before it, or after it. */
export type DateOp = "on" | "before" | "after";

/** One change that makes a task match a term. */
export type Wish =
  | { readonly kind: "due"; readonly date: string | null }
  | { readonly kind: "deadline"; readonly date: string | null }
  | { readonly kind: "priority"; readonly priority: Priority }
  | { readonly kind: "project"; readonly name: string }
  | { readonly kind: "label"; readonly name: string }
  | { readonly kind: "unlabel"; readonly name: string | null }
  | { readonly kind: "unassign" };

/** A compiled filter term: a name for display and the test it applies. */
export interface Term {
  readonly type: string;
  /** What makes a task match, where the term says so plainly. */
  readonly wish?: Wish | undefined;
  /** True when the task matches. */
  test(task: Task, context: QueryContext): boolean;
}

/** Compare a number with a threshold by a date operator. */
function byOp(difference: number, op: DateOp): boolean {
  if (op === "on") {
    return difference === 0;
  }
  return op === "before" ? difference < 0 : difference > 0;
}

/** Compare an ISO date with a term's date. */
function compareIso(value: string, op: DateOp, date: PlainDate): boolean {
  return byOp(compareDates(parseIsoDate(value), date), op);
}

/** Build a term from its type and test. */
function term(type: string, test: Term["test"], wish?: Wish): Term {
  return { type, test, wish };
}

/** The one name a pattern stands for, or undefined when it has wildcards. */
function plainName(raw: string): string | undefined {
  const name = raw.trim().replace(/^"(.*)"$/, "$1");
  return name === "" || name.includes("*") ? undefined : name;
}

/** Matches every task. */
export const allTerm: Term = term("all", () => true);

/**
 * Due on, before, or after a date. On the same day it compares times; a task without one is
 * due some time that day, so neither at, before, nor after a given time.
 */
export function dueTerm(
  op: DateOp,
  date: PlainDate,
  time: number | null,
): Term {
  const iso = formatIsoDate(date);
  return term(
    "due",
    (task) => {
      if (task.due === null) {
        return false;
      }
      if (time === null || task.due.date !== iso) {
        return compareIso(task.due.date, op, date);
      }
      return (
        task.due.time !== null && byOp(parseTime(task.due.time) - time, op)
      );
    },
    op === "on" && time === null ? { kind: "due", date: iso } : undefined,
  );
}

/** Due inside `[from, to]`; an open start includes overdue tasks. */
export function dueWithinTerm(from: PlainDate | null, to: PlainDate): Term {
  return term("dueWithin", (task) => {
    if (task.due === null) {
      return false;
    }
    const date = parseIsoDate(task.due.date);
    const afterFrom = from === null || compareDates(date, from) >= 0;
    return afterFrom && compareDates(date, to) <= 0;
  });
}

/** Due before today. */
export const overdueTerm: Term = term(
  "overdue",
  (task, { today }) =>
    task.due !== null && compareDates(parseIsoDate(task.due.date), today) < 0,
);

/** No due date. */
export const noDateTerm: Term = term("noDate", (task) => task.due === null, {
  kind: "due",
  date: null,
});

/** A due date without a time. */
export const noTimeTerm: Term = term(
  "noTime",
  (task) => task.due?.time === null,
);

/** Deadline on, before, or after a date. */
export function deadlineTerm(op: DateOp, date: PlainDate): Term {
  return term(
    "deadline",
    (task) => task.deadline !== null && compareIso(task.deadline, op, date),
    op === "on" ? { kind: "deadline", date: formatIsoDate(date) } : undefined,
  );
}

/** No deadline. */
export const noDeadlineTerm: Term = term(
  "noDeadline",
  (task) => task.deadline === null,
  { kind: "deadline", date: null },
);

/** Created on, before, or after a date, by the day it was for the account. */
export function createdTerm(op: DateOp, date: PlainDate): Term {
  return term("created", (task, { zone }) =>
    byOp(compareDates(zone.local(Date.parse(task.createdAt)).date, date), op),
  );
}

/** A priority. */
export function priorityTerm(value: Priority): Term {
  return term("priority", (task) => task.priority === value, {
    kind: "priority",
    priority: value,
  });
}

/** Has a label matching the pattern, which was written as `raw`. */
export function labelTerm(pattern: RegExp, raw: string): Term {
  const name = plainName(raw);
  return term(
    "label",
    (task) => task.labels.some((label) => pattern.test(label)),
    name === undefined ? undefined : { kind: "label", name },
  );
}

/** Has no labels. */
export const noLabelsTerm: Term = term(
  "noLabels",
  (task) => task.labels.length === 0,
  { kind: "unlabel", name: null },
);

/** Assigned to someone whose name matches the pattern, or with null, to the user. */
export function assigneeTerm(pattern: RegExp | null): Term {
  return term("assignee", ({ assigneeId }, { userId, people }) => {
    if (assigneeId === null || assigneeId === undefined) {
      return false;
    }
    return pattern === null
      ? assigneeId === userId
      : pattern.test(people?.get(assigneeId) ?? "");
  });
}

/** Assigned to anyone. */
export const assignedTerm: Term = term(
  "assigned",
  (task) => (task.assigneeId ?? null) !== null,
);

/** Assigned to nobody. */
export const unassignedTerm: Term = term(
  "unassigned",
  (task) => (task.assigneeId ?? null) === null,
  { kind: "unassign" },
);

/** Not assigned to someone else. */
export const mineTerm: Term = term(
  "mine",
  ({ assigneeId }, { userId }) =>
    (assigneeId ?? null) === null || assigneeId === userId,
);

/** In any project of a team whose name matches the pattern. */
export function teamTerm(pattern: RegExp): Term {
  return term("team", (task, { projects, teams }) => {
    const name = teams?.get(projects.get(task.projectId)?.teamId ?? "");
    return name !== undefined && pattern.test(name);
  });
}

/**
 * In a project matching the pattern, which was written as `raw`, or with `withChildren`, in
 * any of its sub-projects.
 */
export function projectTerm(
  pattern: RegExp,
  withChildren: boolean,
  raw: string,
): Term {
  const name = plainName(raw);
  const test: Term["test"] = (task, { projects }) => {
    let project = projects.get(task.projectId);
    for (let depth = 0; project !== undefined && depth < 32; depth++) {
      if (pattern.test(project.name)) {
        return true;
      }
      project =
        withChildren && project.parentId !== null
          ? projects.get(project.parentId)
          : undefined;
    }
    return false;
  };
  return term(
    "project",
    test,
    name === undefined ? undefined : { kind: "project", name },
  );
}

/** In a section matching the pattern. */
export function sectionTerm(pattern: RegExp): Term {
  return term("section", (task, { sections }) => {
    const section =
      task.sectionId === null ? undefined : sections.get(task.sectionId);
    return section !== undefined && pattern.test(section.name);
  });
}

/** What a search looks for, in lower case: each word, and each phrase in quotes as a whole. */
export function searchParts(text: string): string[] {
  const lower = text.toLowerCase();
  const parts = [...lower.matchAll(/"([^"]*)"?|[^\s"]+/g)]
    .map(([whole, phrase]) => (phrase ?? whole).trim())
    .filter((part) => part !== "");
  return parts.length === 0 ? [lower.trim()] : parts;
}

/** Title, description, or a comment contains each part of the text, ignoring case. */
export function searchTerm(text: string): Term {
  const needles = searchParts(text);
  return term("search", (task, { comments }) => {
    const content =
      `${task.title}\n${task.description}\n${comments?.get(task.id) ?? ""}`.toLowerCase();
    return needles.every((needle) => content.includes(needle));
  });
}

/** Has a recurring due date. */
export const recurringTerm: Term = term(
  "recurring",
  (task) => (task.due?.recurrence ?? null) !== null,
);

/** Is a sub-task. */
export const subtaskTerm: Term = term(
  "subtask",
  (task) => task.parentId !== null,
);

/** Has no checkbox. */
export const uncompletableTerm: Term = term(
  "uncompletable",
  (task) => task.uncompletable,
);
