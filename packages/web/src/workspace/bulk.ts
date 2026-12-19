/** @file Bulk actions: one change applied to many tasks at once, undone as one step. */

import { parseTaskLine, type Priority, type Task } from "@waymark/core";
import {
  type ActionContext,
  type Command,
  type WorkspaceState,
  ensureLabels,
  lineContextFor,
  setPriority,
  toggleComplete,
  trash,
  updateTask,
} from "@waymark/sync";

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

/** Tasks that are not under another of the tasks: the ones a move or delete acts on directly. */
export function topmost(state: WorkspaceState, tasks: readonly Task[]): Task[] {
  const ids = new Set(tasks.map((task) => task.id));
  const isUnder = ({ parentId }: Task): boolean => {
    const parent = parentId === null ? undefined : state.task.get(parentId);
    return parent !== undefined && (ids.has(parent.id) || isUnder(parent));
  };
  return tasks.filter((task) => !isUnder(task));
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

/** Give every task the due date a phrase names, or clear it with "no date". */
export function bulkSchedule(
  context: ActionContext,
  tasks: readonly Task[],
  phrase: string,
): BulkResult {
  const text = phrase.trim();
  if (/^no (date|due)$/i.test(text)) {
    return done(
      tasks.flatMap((task) => updateTask(context, task, { due: null })),
      "Cleared the date of",
      tasks.length,
    );
  }
  const draft = parseTaskLine(
    `task ${text}`,
    lineContextFor(context.state, context.now),
  );
  if (draft.due === null || draft.title !== "task") {
    return { ok: false, error: `Couldn't read "${text}" as a date.` };
  }
  const due = draft.due;
  return done(
    tasks.flatMap((task) => updateTask(context, task, { due })),
    "Scheduled",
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
  const clean = name.trim().replace(/^@/, "");
  if (!/^[^\s@#]+$/.test(clean)) {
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
