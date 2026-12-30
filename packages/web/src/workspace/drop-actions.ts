/** @file What dropping tasks somewhere means. */

import type { Task } from "@waymark/core";
import {
  TaskActions,
  type ActionContext,
  type Command,
  type Spot,
} from "@waymark/sync";

import { FocusActions } from "./focus.ts";
import { MoveActions } from "./moves.ts";
import type { DropTarget, TaskGroup } from "./views.ts";

/** A dragged task and the group it was dragged out of. */
export interface Dragged {
  readonly task: Task;
  readonly from: TaskGroup | undefined;
}

/** Does what dropping tasks somewhere means. */
export class DropActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** What a drop into a group did, in words: a task whose fields change can stay in place, as with an urgent sub-task. */
  static labelOf(dragged: readonly Dragged[], { drop }: TaskGroup): string {
    const { length } = dragged;
    const isMove =
      drop === undefined ||
      ["section", "project", "focus"].includes(drop.kind) ||
      // Out of the focus is a move, whether or not a field changes with it.
      dragged.some(({ from }) => from?.drop?.kind === "focus");
    if (isMove) {
      return length === 1 ? "Moved task" : `Moved ${String(length)} tasks`;
    }
    const of = length === 1 ? "" : ` of ${String(length)} tasks`;
    return `Changed ${drop.kind === "label" ? "labels" : drop.kind}${of}`;
  }

  /** Commands for dropping a task into a group, before another task or at the end. */
  one(
    task: Task,
    from: TaskGroup | undefined,
    to: TaskGroup,
    beforeId: string | null,
  ): Command[] {
    return beforeId === task.id ? [] : this.all([{ task, from }], to, beforeId);
  }

  /** Commands for dropping several tasks into a group, keeping their order. Sub-tasks follow their parents. */
  all(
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
        beforeId === null ? undefined : this.#context.state.task.get(beforeId);
      return new MoveActions(this.#context).placeAll(
        MoveActions.topmost(this.#context.state, tasks),
        DropActions.#spotFor(target, before),
        beforeId,
      );
    }
    if (target.kind === "project") {
      return [
        ...new MoveActions(this.#context).allToProject(
          MoveActions.topmost(this.#context.state, tasks),
          target.projectId,
        ),
        ...this.#unfocused(dragged),
      ];
    }
    if (target.kind === "focus") {
      return new FocusActions(this.#context).set(tasks, true);
    }
    return [
      // A task and its sub-tasks are in one group, whatever each is itself, and a task can be on a day for its deadline: put back there, they stay as they are.
      ...dragged.flatMap(({ task, from }) =>
        from?.key === to.key ? [] : this.#becoming(task, from, target),
      ),
      ...this.#unfocused(dragged),
    ];
  }

  /** Commands taking out of the focus what was dragged out of it, in one, as it is kept as a whole. */
  #unfocused(dragged: readonly Dragged[]): Command[] {
    const leaving = dragged.filter(({ from }) => from?.drop?.kind === "focus");
    return leaving.length === 0
      ? []
      : new FocusActions(this.#context).set(
          leaving.map(({ task }) => task),
          false,
        );
  }

  /** Commands moving a task's due date to another day, keeping its time and repeat. */
  dueOn(task: Task, date: string | null): Command[] {
    if (date === null) {
      return new TaskActions(this.#context).update(task, { due: null });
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
    return new TaskActions(this.#context).update(task, { due });
  }

  /** The spot a drop lands in: beside the task dropped on, else at the group's top level. */
  static #spotFor(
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
  static #relabel(
    task: Task,
    from: DropTarget | undefined,
    to: string | null,
  ): string[] {
    if (to === null) {
      return [];
    }
    const leaving = from?.kind === "label" ? from.label : null;
    const kept = task.labels.filter(
      (label) => label !== leaving && label !== to,
    );
    return [...kept, to];
  }

  /** Commands giving a task what a group stands for, wherever the task itself stays. */
  #becoming(
    task: Task,
    from: TaskGroup | undefined,
    target: Exclude<DropTarget, { kind: "section" | "project" | "focus" }>,
  ): Command[] {
    switch (target.kind) {
      case "date":
        return this.dueOn(task, target.date);
      case "priority":
        return new TaskActions(this.#context).update(task, {
          priority: target.priority,
        });
      case "assignee":
        return new MoveActions(this.#context).assign(task, target.userId);
      case "label":
        return new TaskActions(this.#context).update(task, {
          labels: DropActions.#relabel(task, from?.drop, target.label),
        });
    }
  }
}
