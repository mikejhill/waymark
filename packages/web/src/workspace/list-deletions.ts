/** @file What the text of a list leaves out, which goes to the trash. */

import type { Task } from "@waymark/core";
import { EntityActions } from "@waymark/sync";

import { CommentLists } from "./comments.ts";
import { LineComparison } from "./line-comparison.ts";
import type { ListPlan, SectionEntry, TaskEntry } from "./list-plan.ts";

/** Trashes what a text leaves out. */
export class ListDeletions {
  readonly #plan: ListPlan;

  constructor(plan: ListPlan) {
    this.#plan = plan;
  }

  /** Trash what no line has the number of. */
  write(): void {
    const along = this.#goingAlong();
    for (const entry of this.#plan.entries) {
      if (!this.#plan.gone.has(entry.id)) {
        continue;
      }
      const others = along.get(entry.id) ?? [];
      if (entry.kind === "section") {
        this.#deleteSection(entry, others);
      } else {
        this.#deleteTask(entry, others);
      }
    }
  }

  /** What the text does not show and what is deleted takes along: completed tasks, and those added since. */
  #goingAlong(): Map<string, Task[]> {
    const along = new Map<string, Task[]>();
    if (this.#plan.gone.size === 0) {
      return along;
    }
    const shown = new Set([
      ...this.#plan.entries.map(({ id }) => id),
      ...this.#plan.tasks.map(({ id }) => id),
    ]);
    for (const task of this.#plan.context.state.task.values()) {
      const holder =
        LineComparison.isLive(task) && !shown.has(task.id)
          ? this.#plan.holderGone(task)
          : null;
      if (holder !== null) {
        along.set(holder, [...(along.get(holder) ?? []), task]);
      }
    }
    return along;
  }

  /** What goes along with something deleted, in words. */
  #withOthers(tasks: readonly Task[], id?: string): string[] {
    const { state } = this.#plan.context;
    const done = tasks.filter(({ completedAt }) => completedAt !== null).length;
    const ids = [
      ...tasks.map((task) => task.id),
      ...(id === undefined ? [] : [id]),
    ];
    const comments = ids.flatMap((each) =>
      new CommentLists(state).on({ kind: "task", id: each }),
    ).length;
    const parts = [
      ...LineComparison.some(tasks.length - done, "task", " added since"),
      ...LineComparison.some(done, "completed task"),
      ...LineComparison.some(comments, "comment"),
    ];
    return parts.length === 0 ? [] : [`with ${parts.join(", ")}`];
  }

  /** Trash a section, and say what goes with it. */
  #deleteSection({ id, name }: SectionEntry, others: readonly Task[]): void {
    if (!LineComparison.isLive(this.#plan.context.state.section.get(id))) {
      return;
    }
    this.#plan.commands.push(
      ...new EntityActions(this.#plan.context).trash("section", id),
    );
    this.#plan.edits.push({
      kind: "deleted",
      name,
      detail: ["section", ...this.#withOthers(others)].join(", "),
    });
  }

  /** Trash a task, and say what goes with it. */
  #deleteTask({ id }: TaskEntry, others: readonly Task[]): void {
    const task = this.#plan.context.state.task.get(id);
    if (task === undefined || !LineComparison.isLive(task)) {
      return;
    }
    this.#plan.edits.push({
      kind: "deleted",
      name: task.title,
      detail: this.#withOthers(others, id).join(""),
    });
    // It goes with the task or section that holds it by then, and comes back with that too.
    if (this.#plan.holderGone(task) === null) {
      this.#plan.commands.push(
        ...new EntityActions(this.#plan.context).trash("task", id),
      );
    }
  }
}
