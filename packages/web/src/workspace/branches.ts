/** @file The sub-tasks of what a list finds, shown under it, so that they can be done and added to in place (P6). */

import { TaskSorter, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { Urgency } from "./urgency.ts";
import type { ResolvedView, TaskGroup, TaskNode, ViewRef } from "./views.ts";

/** Puts sub-tasks under the tasks that a list finds by a query, which finds only some of them by itself. */
export class Branches {
  readonly #view: ResolvedView;
  readonly #tasks: WorkspaceState["task"];
  /** The open sub-tasks of each task. */
  readonly #children: ReadonlyMap<string | null, readonly Task[]>;

  constructor(view: ResolvedView, state: WorkspaceState) {
    this.#view = view;
    this.#tasks = state.task;
    this.#children = Map.groupBy(
      [...state.task.values()].filter(Branches.#isOpen),
      ({ parentId }) => parentId,
    );
  }

  /** Whether a view lists what a query finds; the others have all of a project, in its order. */
  static #isFound(ref: ViewRef): boolean {
    return ref.kind === "builtin"
      ? ref.id === "today" || ref.id === "upcoming"
      : ref.kind === "label" || ref.kind === "saved" || ref.kind === "query";
  }

  /** Whether a task is still to be done. */
  static #isOpen({ completedAt, deletedAt }: Task): boolean {
    return completedAt === null && deletedAt === null;
  }

  /**
   * A view with the open sub-tasks of its tasks. Each task is where the first of it and those under it
   * was found, so what is urgent stays where it was. One found in another group stays there alone.
   */
  static shown(
    view: ResolvedView,
    ref: ViewRef,
    state: WorkspaceState,
  ): ResolvedView {
    if (!Branches.#isFound(ref)) {
      return view;
    }
    const branches = new Branches(view, state);
    const found = new Set(
      view.groups.flatMap(({ nodes }) => nodes.map(({ task }) => task.id)),
    );
    return {
      ...view,
      groups: view.groups.map((group) =>
        group.key === "completed"
          ? group
          : { ...group, nodes: branches.#nodesOf(group, found) },
      ),
    };
  }

  /** A group's tasks as trees. */
  #nodesOf(group: TaskGroup, found: ReadonlySet<string>): TaskNode[] {
    const own = new Set(group.nodes.map(({ task }) => task.id));
    const tops = new Map(
      group.nodes.map(({ task }) => {
        const top = this.#topOf(task, own);
        return [top.id, top] as const;
      }),
    );
    const nodes: TaskNode[] = [];
    const visit = (parent: Task, depth: number, hidden: boolean): void => {
      for (const task of this.#under(parent)) {
        const isOwn = own.has(task.id);
        if (isOwn || (!hidden && !found.has(task.id))) {
          add(task, depth, !isOwn);
        } else {
          // What the list is about is never hidden, however deep it is.
          visit(task, depth, true);
        }
      }
    };
    const add = (task: Task, depth: number, isExtra: boolean): void => {
      nodes.push({
        task,
        depth,
        isParent: (this.#children.get(task.id) ?? []).some(
          ({ id }) => !found.has(id),
        ),
        ...(isExtra ? { isExtra } : {}),
      });
      visit(task, depth + 1, task.collapsed);
    };
    for (const top of tops.values()) {
      add(top, 0, false);
    }
    return nodes;
  }

  /** The sub-tasks of a task, in the order the view has, each as urgent as the most urgent under it. */
  #under({ id }: Task): readonly Task[] {
    const children = this.#children.get(id) ?? [];
    const own = new Map(children.map((task) => [task.id, task]));
    const sorted = TaskSorter.sort(
      children.map((task) => this.#urgent(task)),
      this.#view.order ?? "smart",
    ).flatMap((task) => own.get(task.id) ?? []);
    return this.#view.reversed === true ? sorted.reverse() : sorted;
  }

  /** A task as urgent as the most urgent of all that is under it. */
  #urgent(task: Task): Task {
    const children = this.#children.get(task.id) ?? [];
    return Urgency.of(
      task,
      children.map((child) => this.#urgent(child)),
    );
  }

  /** The highest task over another, or itself, that a group has. */
  #topOf(task: Task, own: ReadonlySet<string>): Task {
    let top = task;
    let above = this.#openParentOf(task);
    while (above !== undefined) {
      top = own.has(above.id) ? above : top;
      above = this.#openParentOf(above);
    }
    return top;
  }

  /** The task that another is under, while that is open. */
  #openParentOf({ parentId }: Task): Task | undefined {
    const parent = this.#tasks.get(parentId ?? "");
    return parent !== undefined && Branches.#isOpen(parent)
      ? parent
      : undefined;
  }
}
