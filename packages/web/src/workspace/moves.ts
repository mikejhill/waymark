/** @file Moving tasks by hand: drag and drop between groups, and keyboard moves (P5). */

import { compareKeys, keyBetween, type Task } from "@waymark/core";
import { membersOf, type Command } from "@waymark/sync";

import { moveDescendants, updateTask, type ActionContext } from "./actions.js";
import type { DropTarget, TaskGroup } from "./views.js";

/** Where a task sits among its siblings. */
interface Spot {
  readonly projectId: string;
  readonly sectionId: string | null;
  readonly parentId: string | null;
}

/** Open, live tasks in a spot, in manual order, leaving one task out. */
function siblingsAt(
  context: ActionContext,
  spot: Spot,
  except: string,
): Task[] {
  return [...context.state.task.values()]
    .filter(
      (task) =>
        task.id !== except &&
        task.deletedAt === null &&
        task.completedAt === null &&
        task.projectId === spot.projectId &&
        task.sectionId === spot.sectionId &&
        task.parentId === spot.parentId,
    )
    .sort((a, b) => compareKeys(a.order, b.order));
}

/** An order key that puts a task right before another sibling, or last. */
function keyBefore(siblings: readonly Task[], beforeId: string | null): string {
  const index =
    beforeId === null
      ? siblings.length
      : siblings.findIndex((task) => task.id === beforeId);
  const at = index === -1 ? siblings.length : index;
  return keyBetween(
    siblings[at - 1]?.order ?? null,
    siblings[at]?.order ?? null,
  );
}

/** Commands putting a task at a spot, before a sibling or last, with its sub-tasks following. */
export function placeAt(
  context: ActionContext,
  task: Task,
  spot: Spot,
  beforeId: string | null,
): Command[] {
  const order = keyBefore(siblingsAt(context, spot, task.id), beforeId);
  return [
    ...updateTask(context, task, { ...spot, order }),
    ...moveDescendants(context, task, spot.projectId),
  ];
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

/** Commands for a drop into a project section, beside the task dropped on. */
function dropInSection(
  context: ActionContext,
  task: Task,
  target: Extract<DropTarget, { kind: "section" }>,
  beforeId: string | null,
): Command[] {
  const before =
    beforeId === null ? undefined : context.state.task.get(beforeId);
  return placeAt(context, task, spotFor(target, before), beforeId);
}

/** Commands for a drop into another project's group: the task goes last at its top level. */
export function dropInProject(
  context: ActionContext,
  task: Task,
  projectId: string,
): Command[] {
  return task.projectId === projectId
    ? []
    : placeAt(
        context,
        task,
        { projectId, sectionId: null, parentId: null },
        null,
      );
}

/** Commands giving a task to a member of its project, or to anyone. */
export function assign(
  context: ActionContext,
  task: Task,
  userId: string | null,
): Command[] {
  const members = membersOf(context.state, task.projectId);
  const known =
    userId === null || members.some((member) => member.userId === userId);
  return !known || (task.assigneeId ?? null) === userId
    ? []
    : updateTask(context, task, { assigneeId: userId });
}

/** Commands for dropping a task into a group, before another task or at the end. */
export function dropTask(
  context: ActionContext,
  task: Task,
  from: TaskGroup | undefined,
  to: TaskGroup,
  beforeId: string | null,
): Command[] {
  const target = to.drop;
  if (target === undefined || beforeId === task.id) {
    return [];
  }
  switch (target.kind) {
    case "section":
      return dropInSection(context, task, target, beforeId);
    case "date":
      return dueOn(context, task, target.date);
    case "priority":
      return updateTask(context, task, { priority: target.priority });
    case "project":
      return dropInProject(context, task, target.projectId);
    case "assignee":
      return assign(context, task, target.userId);
    case "label":
      return updateTask(context, task, {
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
    return updateTask(context, task, { due: null });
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
  return updateTask(context, task, { due });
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
  const siblings = siblingsAt(context, spotOf(task), "");
  const index = siblings.findIndex((sibling) => sibling.id === task.id);
  const others = siblings.filter((sibling) => sibling.id !== task.id);
  const target = index + step;
  if (index === -1 || target < 0 || target >= siblings.length) {
    return [];
  }
  // Without the task, the sibling it passes sits at `target`; land before the one after that.
  const before = others[step === -1 ? target : target + 1]?.id ?? null;
  return updateTask(context, task, {
    order: keyBefore(others, before),
  });
}

/** Commands making a task a sub-task of the sibling above it. */
export function indent(context: ActionContext, task: Task): Command[] {
  const siblings = siblingsAt(context, spotOf(task), "");
  const above = siblings[siblings.findIndex((s) => s.id === task.id) - 1];
  if (above === undefined) {
    return [];
  }
  return placeAt(context, task, { ...spotOf(above), parentId: above.id }, null);
}

/** Commands lifting a sub-task out to sit right after its parent. */
export function outdent(context: ActionContext, task: Task): Command[] {
  const parent =
    task.parentId === null ? undefined : context.state.task.get(task.parentId);
  if (parent === undefined) {
    return [];
  }
  const after = siblingsAt(context, spotOf(parent), "");
  const next = after[after.findIndex((s) => s.id === parent.id) + 1];
  return placeAt(context, task, spotOf(parent), next?.id ?? null);
}
