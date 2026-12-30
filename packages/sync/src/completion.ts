/** @file Completes and reopens tasks, and moves repeating ones on. */

import { Dates, type Task } from "@waymark/core";

import { Commands, type Command } from "./commands.ts";
import { Contents } from "./contents.ts";
import type { Draft } from "./draft.ts";
import { CommandError } from "./errors.ts";
import { Occurrences } from "./occurrences.ts";
import { AccountSettings } from "./settings.ts";

/** Completes and reopens tasks in a draft. */
export class Completion {
  readonly #draft: Draft;

  constructor(draft: Draft) {
    this.#draft = draft;
  }

  /** Mark a task and its open descendants complete. */
  completeTree(task: Task, at: string): void {
    for (const id of [
      task.id,
      ...new Contents(this.#draft.state).descendants(task.id),
    ]) {
      const current = this.#draft.require("task", id);
      if (current.completedAt === null && current.deletedAt === null) {
        const entity: Task = {
          ...current,
          completedAt: at,
          completionCount: current.completionCount + 1,
          updatedAt: at,
        };
        this.#draft.set({ kind: "task", id, entity });
      }
    }
  }

  /** Apply `complete`. */
  complete(command: Extract<Command, { type: "complete" }>): void {
    const { taskId, at, today, occurrence } = command;
    const task = this.#draft.require("task", taskId);
    // The occurrence this device saw was completed or changed elsewhere: completing it again would skip one.
    if (
      occurrence !== undefined &&
      Commands.occurrenceOf(task) !== occurrence
    ) {
      return;
    }
    if (task.uncompletable) {
      throw new CommandError(
        "invalid",
        "This task has no checkbox and cannot be completed",
      );
    }
    if (task.completedAt !== null) {
      return;
    }
    this.#advanceRecurring(task, at, today);
  }

  /** Apply `skip`. */
  skip(command: Extract<Command, { type: "skip" }>): void {
    const { taskId, at, today, occurrence } = command;
    const task = this.#draft.require("task", taskId);
    if (
      task.due === null ||
      task.completedAt !== null ||
      task.deletedAt !== null ||
      Commands.occurrenceOf(task) !== occurrence
    ) {
      return;
    }
    const due = Occurrences.skipping(task.due, {
      today: Dates.parse(today),
      at: Date.parse(at),
      zone: new AccountSettings(this.#draft.state).timeZone(),
    });
    if (due !== null) {
      this.#draft.set({
        kind: "task",
        id: taskId,
        entity: { ...task, due, updatedAt: at },
      });
    }
  }

  /** Apply `uncomplete`, reopening completed ancestors so the task is visible again. */
  uncomplete(taskId: string, at: string): void {
    let task: Task | undefined = this.#draft.require("task", taskId);
    while (task !== undefined) {
      if (task.completedAt !== null) {
        this.#draft.set({
          kind: "task",
          id: task.id,
          entity: { ...task, completedAt: null, updatedAt: at },
        });
      }
      task =
        task.parentId === null
          ? undefined
          : this.#draft.state.task.get(task.parentId);
    }
  }

  /** Advance a recurring task to its next occurrence, or complete it when the rule has ended. */
  #advanceRecurring(task: Task, at: string, today: string): void {
    const due = task.due;
    const rule = due?.recurrence ?? null;
    if (due === null || rule === null) {
      this.completeTree(task, at);
      return;
    }
    const next = Occurrences.after(due, rule, {
      today: Dates.parse(today),
      at: Date.parse(at),
      zone: new AccountSettings(this.#draft.state).timeZone(),
    });
    if (next === null) {
      this.completeTree(task, at);
      return;
    }
    const entity: Task = {
      ...task,
      due: next,
      completionCount: task.completionCount + 1,
      updatedAt: at,
    };
    this.#draft.set({ kind: "task", id: task.id, entity });
  }
}
