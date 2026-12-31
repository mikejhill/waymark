/** @file Commands that change tasks (P3, P4). */

import { Dates, type Priority, type Task } from "@waymark/core";

import { Commands, type Command, type UpdateTarget } from "../commands.ts";
import { Occurrences } from "../occurrences.ts";
import { AccountSettings } from "../settings.ts";
import type { ActionContext } from "./action-context.ts";
import { ReadingContexts } from "./context.ts";
import { Destinations } from "./destinations.ts";
import { EntityActions } from "./entity-actions.ts";

/** Makes the commands that change tasks. */
export class TaskActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands changing some fields of a task. */
  update(
    task: Task,
    changes: Extract<UpdateTarget, { kind: "task" }>["changes"],
  ): Command[] {
    return [
      new EntityActions(this.#context).update({
        kind: "task",
        id: task.id,
        changes,
      }),
    ];
  }

  /** Commands setting a task's priority. */
  setPriority(task: Task, priority: Priority): Command[] {
    return this.update(task, { priority });
  }

  /** Commands completing a task, or reopening a completed one. */
  toggleComplete(task: Task): Command[] {
    const at = this.#context.now.toISOString();
    if (task.completedAt !== null) {
      return [
        { id: this.#context.newId(), type: "uncomplete", at, taskId: task.id },
      ];
    }
    return this.complete(task);
  }

  /**
   * Commands completing an open task; `on` is the day it was done, when that was before today. A
   * repeating task then goes on from that day.
   */
  complete(task: Task, on?: string): Command[] {
    const { state, now, newId } = this.#context;
    const today = Dates.format(new ReadingContexts(state).localDate(now));
    const occurrence = Commands.occurrenceOf(task);
    return [
      {
        id: newId(),
        type: "complete",
        at: now.toISOString(),
        taskId: task.id,
        today,
        ...(on === undefined || on === today ? {} : { on }),
        ...(occurrence === null ? {} : { occurrence }),
      },
    ];
  }

  /** Commands passing over the date of a repeating task; none when it has no next one, or is done. */
  skip(task: Task): Command[] {
    const { state, now, newId } = this.#context;
    const occurrence = Commands.occurrenceOf(task);
    if (
      task.due === null ||
      occurrence === null ||
      task.completedAt !== null ||
      task.deletedAt !== null
    ) {
      return [];
    }
    const today = new ReadingContexts(state).localDate(now);
    const next = Occurrences.skipping(task.due, {
      today,
      at: now.getTime(),
      zone: new AccountSettings(state).timeZone(),
    });
    return next === null
      ? []
      : [
          {
            id: newId(),
            type: "skip",
            at: now.toISOString(),
            taskId: task.id,
            today: Dates.format(today),
            occurrence,
          },
        ];
  }

  /** Commands copying an open task and its live sub-tasks right below it. */
  duplicate(task: Task): Command[] {
    const ids = new Map<string, string>();
    const copy = (source: Task, order: string): Task => {
      const fresh = new EntityActions(this.#context).base();
      ids.set(source.id, fresh.id);
      return {
        ...source,
        ...fresh,
        order,
        parentId:
          source.parentId === null
            ? null
            : (ids.get(source.parentId) ?? source.parentId),
        completedAt: null,
        completionCount: 0,
      };
    };
    const tasks = [
      copy(task, new Destinations(this.#context.state).keyAfter(task)),
      ...new Destinations(this.#context.state)
        .descendantsOf(task.id)
        .filter((child) => child.deletedAt === null)
        .map((child) => copy(child, child.order)),
    ];
    return tasks.map((value) => ({
      id: this.#context.newId(),
      type: "put",
      target: { kind: "task", value },
    }));
  }
}
