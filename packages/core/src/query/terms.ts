/** @file Filter terms: each term is compiled to a test when the query is parsed. */

import {
  Dates,
  TimeOfDay,
  type PlainDate,
  type TimeZone,
} from "../dates/index.ts";
import type { Priority, Project, Section, Task } from "../model/index.ts";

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
  /** The ids of the tasks the user chose to focus on today, for `focus`. */
  readonly focus?: ReadonlySet<string> | undefined;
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

/** Makes filter terms. */
export class Terms {
  /** Matches every task. */
  static readonly all: Term = Terms.#term("all", () => true);
  /** Due before today. */
  static readonly overdue: Term = Terms.#term(
    "overdue",
    (task, { today }) =>
      task.due !== null && Dates.compare(Dates.parse(task.due.date), today) < 0,
  );
  /** No due date. */
  static readonly noDate: Term = Terms.#term(
    "noDate",
    (task) => task.due === null,
    {
      kind: "due",
      date: null,
    },
  );
  /** A due date without a time. */
  static readonly noTime: Term = Terms.#term(
    "noTime",
    (task) => task.due?.time === null,
  );
  /** Has no day that it must be done by. */
  static readonly noDeadline: Term = Terms.#term(
    "noDeadline",
    (task) => task.deadline === null,
    { kind: "deadline", date: null },
  );
  /** Has no labels. */
  static readonly noLabels: Term = Terms.#term(
    "noLabels",
    (task) => task.labels.length === 0,
    { kind: "unlabel", name: null },
  );
  /** Assigned to anyone. */
  static readonly assigned: Term = Terms.#term(
    "assigned",
    (task) => (task.assigneeId ?? null) !== null,
  );
  /** Assigned to nobody. */
  static readonly unassigned: Term = Terms.#term(
    "unassigned",
    (task) => (task.assigneeId ?? null) === null,
    { kind: "unassign" },
  );
  /** Not assigned to someone else. */
  static readonly mine: Term = Terms.#term(
    "mine",
    ({ assigneeId }, { userId }) =>
      (assigneeId ?? null) === null || assigneeId === userId,
  );
  /** Chosen by the user to focus on today. */
  static readonly focus: Term = Terms.#term(
    "focus",
    ({ id }, { focus }) => focus?.has(id) === true,
  );
  /** Has a recurring due date. */
  static readonly recurring: Term = Terms.#term(
    "recurring",
    (task) => (task.due?.recurrence ?? null) !== null,
  );
  /** Is a sub-task. */
  static readonly subtask: Term = Terms.#term(
    "subtask",
    (task) => task.parentId !== null,
  );
  /** Has no checkbox. */
  static readonly uncompletable: Term = Terms.#term(
    "uncompletable",
    (task) => task.uncompletable,
  );

  /**
   * Due on, before, or after a date. On the same day it compares times; a task without one is
   * due some time that day, so neither at, before, nor after a given time.
   */
  static due(op: DateOp, date: PlainDate, time: number | null): Term {
    const iso = Dates.format(date);
    return Terms.#term(
      "due",
      (task) => {
        if (task.due === null) {
          return false;
        }
        if (time === null || task.due.date !== iso) {
          return Terms.#compareIso(task.due.date, op, date);
        }
        return (
          task.due.time !== null &&
          Terms.#byOp(TimeOfDay.parse(task.due.time) - time, op)
        );
      },
      op === "on" && time === null ? { kind: "due", date: iso } : undefined,
    );
  }

  /** Due inside `[from, to]`; an open start includes overdue tasks. */
  static dueWithin(from: PlainDate | null, to: PlainDate): Term {
    return Terms.#term("dueWithin", (task) => {
      if (task.due === null) {
        return false;
      }
      const date = Dates.parse(task.due.date);
      const afterFrom = from === null || Dates.compare(date, from) >= 0;
      return afterFrom && Dates.compare(date, to) <= 0;
    });
  }

  /** Deadline on, before, or after a date. */
  static deadline(op: DateOp, date: PlainDate): Term {
    return Terms.#term(
      "deadline",
      (task) =>
        task.deadline !== null && Terms.#compareIso(task.deadline, op, date),
      op === "on" ? { kind: "deadline", date: Dates.format(date) } : undefined,
    );
  }

  /** Created on, before, or after a date, by the day it was for the account. */
  static created(op: DateOp, date: PlainDate): Term {
    return Terms.#term("created", (task, { zone }) =>
      Terms.#byOp(
        Dates.compare(zone.local(Date.parse(task.createdAt)).date, date),
        op,
      ),
    );
  }

  /** A priority. */
  static priority(value: Priority): Term {
    return Terms.#term("priority", (task) => task.priority === value, {
      kind: "priority",
      priority: value,
    });
  }

  /** Has a label matching the pattern, which was written as `raw`. */
  static label(pattern: RegExp, raw: string): Term {
    const name = Terms.#plainName(raw);
    return Terms.#term(
      "label",
      (task) => task.labels.some((label) => pattern.test(label)),
      name === undefined ? undefined : { kind: "label", name },
    );
  }

  /** Assigned to someone whose name matches the pattern, or with null, to the user. */
  static assignee(pattern: RegExp | null): Term {
    return Terms.#term("assignee", ({ assigneeId }, { userId, people }) => {
      if (assigneeId === null || assigneeId === undefined) {
        return false;
      }
      return pattern === null
        ? assigneeId === userId
        : pattern.test(people?.get(assigneeId) ?? "");
    });
  }

  /** In any project of a team whose name matches the pattern. */
  static team(pattern: RegExp): Term {
    return Terms.#term("team", (task, { projects, teams }) => {
      const name = teams?.get(projects.get(task.projectId)?.teamId ?? "");
      return name !== undefined && pattern.test(name);
    });
  }

  /**
   * In a project matching the pattern, which was written as `raw`, or with `withChildren`, in
   * any of its sub-projects.
   */
  static project(pattern: RegExp, withChildren: boolean, raw: string): Term {
    const name = Terms.#plainName(raw);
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
    return Terms.#term(
      "project",
      test,
      name === undefined ? undefined : { kind: "project", name },
    );
  }

  /** In a section matching the pattern. */
  static section(pattern: RegExp): Term {
    return Terms.#term("section", (task, { sections }) => {
      const section =
        task.sectionId === null ? undefined : sections.get(task.sectionId);
      return section !== undefined && pattern.test(section.name);
    });
  }

  /** What a search looks for, in lower case: each word, and each phrase in quotes as a whole. */
  static searchParts(text: string): string[] {
    const lower = text.toLowerCase();
    const parts = [...lower.matchAll(/"([^"]*)"?|[^\s"]+/g)]
      .map(([whole, phrase]) => (phrase ?? whole).trim())
      .filter((part) => part !== "");
    return parts.length === 0 ? [lower.trim()] : parts;
  }

  /** Title, description, or a comment contains each part of the text, ignoring case. */
  static search(text: string): Term {
    const needles = Terms.searchParts(text);
    return Terms.#term("search", (task, { comments }) => {
      const content =
        `${task.title}\n${task.description}\n${comments?.get(task.id) ?? ""}`.toLowerCase();
      return needles.every((needle) => content.includes(needle));
    });
  }

  /** Compare a number with a threshold by a date operator. */
  static #byOp(difference: number, op: DateOp): boolean {
    if (op === "on") {
      return difference === 0;
    }
    return op === "before" ? difference < 0 : difference > 0;
  }

  /** Compare an ISO date with a term's date. */
  static #compareIso(value: string, op: DateOp, date: PlainDate): boolean {
    return Terms.#byOp(Dates.compare(Dates.parse(value), date), op);
  }

  /** Build a term from its type and test. */
  static #term(type: string, test: Term["test"], wish?: Wish): Term {
    return { type, test, wish };
  }

  /** The one name a pattern stands for, or undefined when it has wildcards. */
  static #plainName(raw: string): string | undefined {
    const name = raw.trim().replace(/^"(.*)"$/, "$1");
    return name === "" || name.includes("*") ? undefined : name;
  }
}
