/** @file Moving tasks by hand: drag and drop between groups, and keyboard moves (P5). */

import { OrderKeys, type Task } from "@waymark/core";
import {
  Access,
  Placing,
  TaskActions,
  type ActionContext,
  type Command,
  type Spot,
  type WorkspaceState,
} from "@waymark/sync";

import { FoldActions } from "./folding.ts";

/** Moves tasks to other places. */
export class MoveActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Tasks that are not under another of the tasks: the ones a move or delete acts on directly. */
  static topmost(state: WorkspaceState, tasks: readonly Task[]): Task[] {
    const ids = new Set(tasks.map((task) => task.id));
    const isUnder = ({ parentId }: Task): boolean => {
      const parent = parentId === null ? undefined : state.task.get(parentId);
      return parent !== undefined && (ids.has(parent.id) || isUnder(parent));
    };
    return tasks.filter((task) => !isUnder(task));
  }

  /**
   * Commands putting tasks in a spot one after another, before a sibling or last. Their keys
   * are worked out together, so that many tasks in one place still get short ones.
   */
  placeAll(
    tasks: readonly Task[],
    spot: Spot,
    beforeId: string | null,
  ): Command[] {
    const moving = new Set(tasks.map((task) => task.id));
    if (this.#isWithin(spot.parentId, moving)) {
      return [];
    }
    const all = new Placing(this.#context).siblingsAt(spot, "");
    const at =
      beforeId === null
        ? all.length
        : all.findIndex((task) => task.id === beforeId);
    // Dropped on one of their own, they land before the next one that stays.
    const anchor =
      all
        .slice(at === -1 ? all.length : at)
        .find((task) => !moving.has(task.id))?.id ?? null;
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
      ...new Placing(this.#context).makeRoom(moved),
      ...tasks.flatMap((task, index) =>
        new TaskActions(this.#context).update(task, {
          ...spot,
          order: orders[index] ?? order,
        }),
      ),
    ];
  }

  /** Commands for a drop into another project's group: the tasks go last at its top level. */
  allToProject(tasks: readonly Task[], projectId: string): Command[] {
    return this.placeAll(
      tasks.filter((task) => task.projectId !== projectId),
      { projectId, sectionId: null, parentId: null },
      null,
    );
  }

  /** Commands putting a task last in another project. */
  toProject(task: Task, projectId: string): Command[] {
    return this.allToProject([task], projectId);
  }

  /** Commands giving a task to a member of its project, or to anyone. */
  assign(task: Task, userId: string | null): Command[] {
    const members = new Access(this.#context.state).membersOf(task.projectId);
    const known =
      userId === null || members.some((member) => member.userId === userId);
    return !known || (task.assigneeId ?? null) === userId
      ? []
      : new TaskActions(this.#context).update(task, { assigneeId: userId });
  }

  /** Commands moving a task one place up or down among its siblings. */
  byOne(task: Task, step: -1 | 1): Command[] {
    const siblings = new Placing(this.#context).siblingsAt(
      MoveActions.#spotOf(task),
      "",
    );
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
      ...new Placing(this.#context).makeRoom(moved),
      ...new TaskActions(this.#context).update(task, { order }),
    ];
  }

  /** Commands making a task a sub-task of the sibling above it. */
  indent(task: Task): Command[] {
    const siblings = new Placing(this.#context).siblingsAt(
      MoveActions.#spotOf(task),
      "",
    );
    const above = siblings[siblings.findIndex((s) => s.id === task.id) - 1];
    if (above === undefined) {
      return [];
    }
    return [
      ...new Placing(this.#context).placeAt(
        task,
        { ...MoveActions.#spotOf(above), parentId: above.id },
        null,
      ),
      // It stays in sight.
      ...new FoldActions(this.#context).foldTask(above.id, false),
    ];
  }

  /** Commands lifting a sub-task out to sit right after its parent. */
  outdent(task: Task): Command[] {
    const parent =
      task.parentId === null
        ? undefined
        : this.#context.state.task.get(task.parentId);
    if (parent === undefined) {
      return [];
    }
    const after = new Placing(this.#context).siblingsAt(
      MoveActions.#spotOf(parent),
      "",
    );
    const next = after[after.findIndex((s) => s.id === parent.id) + 1];
    return new Placing(this.#context).placeAt(
      task,
      MoveActions.#spotOf(parent),
      next?.id ?? null,
    );
  }

  /** Whether a task is one of some tasks, or under one of them. */
  #isWithin(taskId: string | null, ids: ReadonlySet<string>): boolean {
    if (taskId === null) {
      return false;
    }
    const parentId = this.#context.state.task.get(taskId)?.parentId ?? null;
    return ids.has(taskId) || this.#isWithin(parentId, ids);
  }

  /** The spot a task sits in now. */
  static #spotOf(task: Task): Spot {
    return {
      projectId: task.projectId,
      sectionId: task.sectionId,
      parentId: task.parentId,
    };
  }
}
