/** @file Bulk actions: one change applied to many tasks at once, undone as one step. */

import { Dates, type Priority, type Task } from "@waymark/core";
import {
  FocusMarks,
  EntityActions,
  LabelNames,
  TaskActions,
  type ActionContext,
  type Command,
} from "@waymark/sync";

import { FieldActions, type DateChange } from "./fields.ts";
import { FocusActions } from "./focus.ts";
import { MoveActions } from "./moves.ts";
import { RepeatRules } from "./repeats.ts";

/** A bulk action's commands and the label its undo toast shows, or why it cannot run. */
export type BulkResult =
  | { readonly ok: true; readonly commands: Command[]; readonly label: string }
  | { readonly ok: false; readonly error: string };

/** Does one thing to several tasks. */
export class BulkActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** "3 tasks" or "1 task". */
  static countOf(count: number): string {
    return `${String(count)} ${count === 1 ? "task" : "tasks"}`;
  }

  /** Complete every open task among them. */
  complete(tasks: readonly Task[]): BulkResult {
    const open = tasks.filter(
      (task) => task.completedAt === null && !task.uncompletable,
    );
    return BulkActions.#done(
      open.flatMap((task) =>
        new TaskActions(this.#context).toggleComplete(task),
      ),
      "Completed",
      open.length,
    );
  }

  /** Whether a task's repeat ends before a day. */
  static endsBefore({ due }: Pick<Task, "due">, day: string): boolean {
    const rule = due?.recurrence ?? null;
    const until = rule?.until ?? null;
    // With no date left, the repeat could not be written as text either.
    return until !== null && rule !== null && !RepeatRules.everFalls(rule, day);
  }

  /** Give every task the same priority. */
  setPriority(tasks: readonly Task[], priority: Priority): BulkResult {
    return BulkActions.#done(
      tasks.flatMap((task) =>
        new TaskActions(this.#context).setPriority(task, priority),
      ),
      `Set priority ${String(priority)} on`,
      tasks.length,
    );
  }

  /** Change when every task is due, or none of them. A new day keeps each one's time and repeat. */
  setDue(tasks: readonly Task[], change: DateChange): BulkResult {
    const late = tasks.filter((task) =>
      BulkActions.#endsTooSoon(task, change),
    ).length;
    if (late > 0) {
      return {
        ok: false,
        error: `The repeat would end before the date of ${BulkActions.countOf(late)}.`,
      };
    }
    return BulkActions.#done(
      tasks.flatMap((task) =>
        new FieldActions(this.#context).changeDue(task, change),
      ),
      change.kind === "none" ? "Cleared the date of" : "Scheduled",
      tasks.length,
    );
  }

  /** Take the deadline off every task. */
  removeDeadline(tasks: readonly Task[]): BulkResult {
    return BulkActions.#done(
      tasks.flatMap((task) =>
        new FieldActions(this.#context).changeDeadline(task, { kind: "none" }),
      ),
      "Removed the deadline of",
      tasks.length,
    );
  }

  /** Whether any of some tasks has a next date to skip to. */
  static maySkip(tasks: readonly Task[]): boolean {
    return tasks.some(
      (task) =>
        task.completedAt === null && (task.due?.recurrence ?? null) !== null,
    );
  }

  /** Pass over the date of each open repeating task, without completing it. */
  skip(tasks: readonly Task[]): BulkResult {
    const skipped = tasks.flatMap((task) => {
      const commands = new TaskActions(this.#context).skip(task);
      return commands.length === 0 ? [] : [{ task, commands }];
    });
    if (skipped.length === 0) {
      return { ok: false, error: "There is no next date to skip to." };
    }
    // What is passed over is not for today.
    const focus = new FocusActions(this.#context);
    const leaving = skipped.flatMap(({ task }) =>
      focus.holds([task]) ? [task] : [],
    );
    return BulkActions.#done(
      [
        ...skipped.flatMap(({ commands }) => commands),
        ...(leaving.length === 0 ? [] : focus.set(leaving, false)),
      ],
      "Skipped to the next date of",
      skipped.length,
    );
  }

  /** Put every task in the focus of today, or take them all out when they are in it. */
  toggleFocus(tasks: readonly Task[]): BulkResult {
    const open = tasks.filter((task) => task.completedAt === null);
    if (open.length === 0) {
      return { ok: false, error: "Only open tasks can be in the focus." };
    }
    const actions = new FocusActions(this.#context);
    const focused = !actions.holds(open);
    if (focused && !actions.mayAdd(open)) {
      return { ok: false, error: FocusMarks.tooMuch };
    }
    return {
      ok: true,
      commands: actions.set(open, focused),
      label: `${focused ? "Added" : "Removed"} ${BulkActions.countOf(open.length)} ${focused ? "to" : "from"} today’s focus`,
    };
  }

  /** Move tasks to a project; sub-tasks go with their parents. */
  move(tasks: readonly Task[], projectId: string): BulkResult {
    const moving = MoveActions.topmost(this.#context.state, tasks).filter(
      (task) => task.projectId !== projectId,
    );
    return BulkActions.#done(
      moving.flatMap((task) =>
        new TaskActions(this.#context).update(task, {
          projectId,
          sectionId: null,
          parentId: null,
        }),
      ),
      "Moved",
      moving.length,
    );
  }

  /** Add a label to every task that does not have it yet. */
  label(tasks: readonly Task[], name: string): BulkResult {
    const clean = FieldActions.labelName(name);
    if (clean === null) {
      return { ok: false, error: "A label is one word without spaces." };
    }
    const labels = new LabelNames(this.#context).ensure([clean]);
    const [label = clean] = labels.names;
    const missing = tasks.filter((task) => !task.labels.includes(label));
    return BulkActions.#done(
      [
        ...labels.commands,
        ...missing.flatMap((task) =>
          new TaskActions(this.#context).update(task, {
            labels: [...task.labels, label],
          }),
        ),
      ],
      `Added @${label} to`,
      missing.length,
    );
  }

  /** Move tasks to the trash; sub-tasks go with their parents. */
  delete(tasks: readonly Task[]): BulkResult {
    const roots = MoveActions.topmost(this.#context.state, tasks);
    return BulkActions.#done(
      roots.flatMap((task) =>
        new EntityActions(this.#context).trash("task", task.id),
      ),
      "Deleted",
      roots.length,
    );
  }

  /** Wrap commands for a bulk action with its label. */
  static #done(commands: Command[], verb: string, count: number): BulkResult {
    return {
      ok: true,
      commands,
      label: `${verb} ${BulkActions.countOf(count)}`,
    };
  }

  /** Whether a date change is a repeat that would end before a task's date, which it cannot take. */
  static #endsTooSoon(task: Task, change: DateChange): boolean {
    if (change.kind === "day") {
      return BulkActions.endsBefore(task, change.date);
    }
    if (change.kind === "due") {
      return BulkActions.endsBefore({ due: change.due }, change.due.date);
    }
    return (
      change.kind === "repeat" &&
      change.rule !== null &&
      !RepeatRules.everFalls(
        change.rule,
        task.due?.date ?? Dates.format(change.today),
      )
    );
  }
}
