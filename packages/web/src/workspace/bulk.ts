/** @file Bulk actions: one change applied to many tasks at once, undone as one step. */

import { formatIsoDate, type Priority, type Task } from "@waymark/core";
import {
  type ActionContext,
  type Command,
  ensureLabels,
  setPriority,
  toggleComplete,
  trash,
  updateTask,
} from "@waymark/sync";

import { topmost } from "./moves.js";
import { changeDue, labelName, type DateChange } from "./fields.js";
import { everFalls } from "./repeats.js";

/** A bulk action's commands and the label its undo toast shows, or why it cannot run. */
export type BulkResult =
  | { readonly ok: true; readonly commands: Command[]; readonly label: string }
  | { readonly ok: false; readonly error: string };

/** "3 tasks" or "1 task". */
export function countOf(count: number): string {
  return `${String(count)} ${count === 1 ? "task" : "tasks"}`;
}

/** Wrap commands for a bulk action with its label. */
function done(commands: Command[], verb: string, count: number): BulkResult {
  return { ok: true, commands, label: `${verb} ${countOf(count)}` };
}

/** Complete every open task among them. */
export function bulkComplete(
  context: ActionContext,
  tasks: readonly Task[],
): BulkResult {
  const open = tasks.filter(
    (task) => task.completedAt === null && !task.uncompletable,
  );
  return done(
    open.flatMap((task) => toggleComplete(context, task)),
    "Completed",
    open.length,
  );
}

/** Give every task the same priority. */
export function bulkPriority(
  context: ActionContext,
  tasks: readonly Task[],
  priority: Priority,
): BulkResult {
  return done(
    tasks.flatMap((task) => setPriority(context, task, priority)),
    `Set priority ${String(priority)} on`,
    tasks.length,
  );
}

/** Whether a date change is a repeat that would end before a task's date, which it cannot take. */
function endsTooSoon(task: Task, change: DateChange): boolean {
  return (
    change.kind === "repeat" &&
    change.rule !== null &&
    !everFalls(change.rule, task.due?.date ?? formatIsoDate(change.today))
  );
}

/** Change when every task is due, or none of them. A new day keeps each one's time and repeat. */
export function bulkDue(
  context: ActionContext,
  tasks: readonly Task[],
  change: DateChange,
): BulkResult {
  const late = tasks.filter((task) => endsTooSoon(task, change)).length;
  if (late > 0) {
    return {
      ok: false,
      error: `The repeat would end before the date of ${countOf(late)}.`,
    };
  }
  return done(
    tasks.flatMap((task) => changeDue(context, task, change)),
    change.kind === "none" ? "Cleared the date of" : "Scheduled",
    tasks.length,
  );
}

/** Move tasks to a project; sub-tasks go with their parents. */
export function bulkMove(
  context: ActionContext,
  tasks: readonly Task[],
  projectId: string,
): BulkResult {
  const moving = topmost(context.state, tasks).filter(
    (task) => task.projectId !== projectId,
  );
  return done(
    moving.flatMap((task) =>
      updateTask(context, task, {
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
export function bulkLabel(
  context: ActionContext,
  tasks: readonly Task[],
  name: string,
): BulkResult {
  const clean = labelName(name);
  if (clean === null) {
    return { ok: false, error: "A label is one word without spaces." };
  }
  const labels = ensureLabels(context, [clean]);
  const [label = clean] = labels.names;
  const missing = tasks.filter((task) => !task.labels.includes(label));
  return done(
    [
      ...labels.commands,
      ...missing.flatMap((task) =>
        updateTask(context, task, { labels: [...task.labels, label] }),
      ),
    ],
    `Added @${label} to`,
    missing.length,
  );
}

/** Move tasks to the trash; sub-tasks go with their parents. */
export function bulkDelete(
  context: ActionContext,
  tasks: readonly Task[],
): BulkResult {
  const roots = topmost(context.state, tasks);
  return done(
    roots.flatMap((task) => trash(context, "task", task.id)),
    "Deleted",
    roots.length,
  );
}
