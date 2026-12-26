/** @file Moving tasks by hand: drag and drop between groups, and keyboard moves (P5). */

import { OrderKeys, type Task } from "@waymark/core";
import {
  type ActionContext,
  type Command,
  Placing,
  Access,
  type Spot,
  TaskActions,
  type WorkspaceState,
} from "@waymark/sync";

import { foldTask } from "./folding.ts";
import type { DropTarget, TaskGroup } from "./views.ts";

/** Tasks that are not under another of the tasks: the ones a move or delete acts on directly. */
export function topmost(state: WorkspaceState, tasks: readonly Task[]): Task[] {
  const ids = new Set(tasks.map((task) => task.id));
  const isUnder = ({ parentId }: Task): boolean => {
    const parent = parentId === null ? undefined : state.task.get(parentId);
    return parent !== undefined && (ids.has(parent.id) || isUnder(parent));
  };
  return tasks.filter((task) => !isUnder(task));
}

/** The spot a drop lands in: beside the task dropped on, else at the group's top level. */
function spotFor(
  target: Extract<DropTarget, { kind: "section" }>,
  before: Task | undefined,
): Spot {
  if (before !== undefined) {
    return {
      projectId: before.projectId,
      sectionId: before.sectionId,
      parentId: before.parentId,
    };
  }
  return {
    projectId: target.projectId,
    sectionId: target.sectionId,
    parentId: null,
  };
}

/** The labels a task has after moving from one label group to another. */
function relabel(
  task: Task,
  from: DropTarget | undefined,
  to: string | null,
): string[] {
  if (to === null) {
    return [];
  }
  const leaving = from?.kind === "label" ? from.label : null;
  const kept = task.labels.filter((label) => label !== leaving && label !== to);
  return [...kept, to];
}

/**
 * Commands putting tasks in a spot one after another, before a sibling or last. Their keys
 * are worked out together, so that many tasks in one place still get short ones.
 */
function placeAll(
  context: ActionContext,
  tasks: readonly Task[],
  spot: Spot,
  beforeId: string | null,
): Command[] {
  const moving = new Set(tasks.map((task) => task.id));
  if (isWithin(context, spot.parentId, moving)) {
    return [];
  }
  const all = new Placing(context).siblingsAt(spot, "");
  const at =
    beforeId === null
      ? all.length
      : all.findIndex((task) => task.id === beforeId);
  // Dropped on one of their own, they land before the next one that stays.
  const anchor =
    all.slice(at === -1 ? all.length : at).find((task) => !moving.has(task.id))
      ?.id ?? null;
  const staying = all.filter((task) => !moving.has(task.id));
  const { order, moved } = Placing.keyBefore(staying, anchor);
  const next =
    moved.find(({ item }) => item.id === anchor)?.order ??
    staying.find((task) => task.id === anchor)?.order ??
    null;
  const orders = [
    order,
    ...OrderKeys.manyBetween(order, next, tasks.length - 1),
  ];
  return [
    ...new Placing(context).makeRoom(moved),
    ...tasks.flatMap((task, index) =>
      new TaskActions(context).update(task, {
        ...spot,
        order: orders[index] ?? order,
      }),
    ),
  ];
}

/** Whether a task is one of some tasks, or under one of them. */
function isWithin(
  context: ActionContext,
  taskId: string | null,
  ids: ReadonlySet<string>,
): boolean {
  if (taskId === null) {
    return false;
  }
  const parentId = context.state.task.get(taskId)?.parentId ?? null;
  return ids.has(taskId) || isWithin(context, parentId, ids);
}

/** Commands for a drop into another project's group: the tasks go last at its top level. */
export function dropInProject(
  context: ActionContext,
  tasks: readonly Task[],
  projectId: string,
): Command[] {
  return placeAll(
    context,
    tasks.filter((task) => task.projectId !== projectId),
    { projectId, sectionId: null, parentId: null },
    null,
  );
}

/** Commands putting a task last in another project. */
export function moveToProject(
  context: ActionContext,
  task: Task,
  projectId: string,
): Command[] {
  return dropInProject(context, [task], projectId);
}

/** Commands giving a task to a member of its project, or to anyone. */
export function assign(
  context: ActionContext,
  task: Task,
  userId: string | null,
): Command[] {
  const members = new Access(context.state).membersOf(task.projectId);
  const known =
    userId === null || members.some((member) => member.userId === userId);
  return !known || (task.assigneeId ?? null) === userId
    ? []
    : new TaskActions(context).update(task, { assigneeId: userId });
}

/** A dragged task and the group it was dragged out of. */
export interface Dragged {
  readonly task: Task;
  readonly from: TaskGroup | undefined;
}

/** Commands for dropping a task into a group, before another task or at the end. */
export function dropTask(
  context: ActionContext,
  task: Task,
  from: TaskGroup | undefined,
  to: TaskGroup,
  beforeId: string | null,
): Command[] {
  return beforeId === task.id
    ? []
    : dropTasks(context, [{ task, from }], to, beforeId);
}

/** Commands for dropping several tasks into a group, keeping their order. Sub-tasks follow their parents. */
export function dropTasks(
  context: ActionContext,
  dragged: readonly Dragged[],
  to: TaskGroup,
  beforeId: string | null,
): Command[] {
  const target = to.drop;
  if (target === undefined) {
    return [];
  }
  const tasks = dragged.map(({ task }) => task);
  if (target.kind === "section") {
    const before =
      beforeId === null ? undefined : context.state.task.get(beforeId);
    return placeAll(
      context,
      topmost(context.state, tasks),
      spotFor(target, before),
      beforeId,
    );
  }
  if (target.kind === "project") {
    return dropInProject(
      context,
      topmost(context.state, tasks),
      target.projectId,
    );
  }
  return dragged.flatMap(({ task, from }) =>
    becoming(context, task, from, target),
  );
}

/** Commands giving a task what a group stands for, wherever the task itself stays. */
function becoming(
  context: ActionContext,
  task: Task,
  from: TaskGroup | undefined,
  target: Exclude<DropTarget, { kind: "section" | "project" }>,
): Command[] {
  switch (target.kind) {
    case "date":
      return dueOn(context, task, target.date);
    case "priority":
      return new TaskActions(context).update(task, {
        priority: target.priority,
      });
    case "assignee":
      return assign(context, task, target.userId);
    case "label":
      return new TaskActions(context).update(task, {
        labels: relabel(task, from?.drop, target.label),
      });
  }
}

/** Commands moving a task's due date to another day, keeping its time and repeat. */
export function dueOn(
  context: ActionContext,
  task: Task,
  date: string | null,
): Command[] {
  if (date === null) {
    return new TaskActions(context).update(task, { due: null });
  }
  if (task.due?.date === date) {
    return [];
  }
  const due =
    task.due === null
      ? { date, time: null, recurrence: null, text: date }
      : {
          ...task.due,
          date,
          text: task.due.recurrence === null ? date : task.due.text,
        };
  return new TaskActions(context).update(task, { due });
}

/** The spot a task sits in now. */
function spotOf(task: Task): Spot {
  return {
    projectId: task.projectId,
    sectionId: task.sectionId,
    parentId: task.parentId,
  };
}

/** Commands moving a task one place up or down among its siblings. */
export function moveByOne(
  context: ActionContext,
  task: Task,
  step: -1 | 1,
): Command[] {
  const siblings = new Placing(context).siblingsAt(spotOf(task), "");
  const index = siblings.findIndex((sibling) => sibling.id === task.id);
  const others = siblings.filter((sibling) => sibling.id !== task.id);
  const target = index + step;
  if (index === -1 || target < 0 || target >= siblings.length) {
    return [];
  }
  // Among the others, whoever stands at `target` is the one to land before.
  const { order, moved } = Placing.keyBefore(
    others,
    others[target]?.id ?? null,
  );
  return [
    ...new Placing(context).makeRoom(moved),
    ...new TaskActions(context).update(task, { order }),
  ];
}

/** Commands making a task a sub-task of the sibling above it. */
export function indent(context: ActionContext, task: Task): Command[] {
  const siblings = new Placing(context).siblingsAt(spotOf(task), "");
  const above = siblings[siblings.findIndex((s) => s.id === task.id) - 1];
  if (above === undefined) {
    return [];
  }
  return [
    ...new Placing(context).placeAt(
      task,
      { ...spotOf(above), parentId: above.id },
      null,
    ),
    // It stays in sight.
    ...foldTask(context, above.id, false),
  ];
}

/** Commands lifting a sub-task out to sit right after its parent. */
export function outdent(context: ActionContext, task: Task): Command[] {
  const parent =
    task.parentId === null ? undefined : context.state.task.get(task.parentId);
  if (parent === undefined) {
    return [];
  }
  const after = new Placing(context).siblingsAt(spotOf(parent), "");
  const next = after[after.findIndex((s) => s.id === parent.id) + 1];
  return new Placing(context).placeAt(task, spotOf(parent), next?.id ?? null);
}
