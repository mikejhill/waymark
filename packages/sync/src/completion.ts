/** @file Completes and reopens tasks, and moves repeating ones on. */

import { Dates, type Task } from "@waymark/core";

import { Commands, type Command } from "./commands.ts";
import { Contents } from "./contents.ts";
import type { Draft } from "./draft.ts";
import { CommandError } from "./errors.ts";
import { Occurrences } from "./occurrences.ts";
import { AccountSettings } from "./settings.ts";

/** The day and the moment a task was done. */
type Done = Parameters<typeof Occurrences.after>[2];

/** Completes and reopens tasks in a draft. */
export class Completion {
  /** Minutes from midnight to noon. */
  static readonly #noon = 720;
  readonly #draft: Draft;

  constructor(draft: Draft) {
    this.#draft = draft;
  }

  /** Mark a task and its open descendants complete, as of `doneAt` when that was earlier. */
  completeTree(task: Task, at: string, doneAt = at): void {
    for (const id of [
      task.id,
      ...new Contents(this.#draft.state).descendants(task.id),
    ]) {
      const current = this.#draft.require("task", id);
      if (current.completedAt === null && current.deletedAt === null) {
        const entity: Task = {
          ...current,
          completedAt: doneAt,
          completionCount: current.completionCount + 1,
          updatedAt: at,
        };
        this.#draft.set({ kind: "task", id, entity });
      }
    }
  }

  /** Apply `complete`. */
  complete(command: Extract<Command, { type: "complete" }>): void {
    const { taskId, at, occurrence } = command;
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
    this.#advanceRecurring(task, at, this.#doneOn(command));
  }

  /**
   * The day and the moment a task was done. Only the day of an earlier one is known, so it counts
   * as done at the time of day it is said.
   */
  #doneOn({
    at,
    today,
    on = today,
  }: Extract<Command, { type: "complete" }>): Done {
    const zone = new AccountSettings(this.#draft.state).timeZone();
    if (on > today) {
      throw new CommandError(
        "invalid",
        "A task cannot be completed on a day to come",
      );
    }
    const day = Dates.parse(on);
    const now = Date.parse(at);
    if (on === today) {
      return { today: day, at: now, zone };
    }
    const then = zone.instant(day, zone.local(now).minutes);
    // Clocks that go forward late in the evening can push that time into the next day.
    const isThatDay = Dates.isSame(zone.local(then).date, day);
    return {
      today: day,
      at: isThatDay ? then : zone.instant(day, Completion.#noon),
      zone,
    };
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
  #advanceRecurring(task: Task, at: string, done: Done): void {
    const due = task.due;
    const rule = due?.recurrence ?? null;
    const doneAt = new Date(done.at).toISOString();
    if (due === null || rule === null) {
      this.completeTree(task, at, doneAt);
      return;
    }
    const next = Occurrences.after(due, rule, done);
    if (next === null) {
      this.completeTree(task, at, doneAt);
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
