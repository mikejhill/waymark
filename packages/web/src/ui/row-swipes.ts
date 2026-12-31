/** @file What swiping a row does. */

import type { Task } from "@waymark/core";
import { flushSync } from "react-dom";

import {
  BulkActions,
  EntityActions,
  Preferences,
  TaskActions,
  type SwipeAction,
} from "../workspace/index.ts";
import type { Controller } from "./Controller.tsx";
import { Reach } from "./reach.ts";
import { RowTyping } from "./row-work.ts";

/** The row that is swiped. */
interface SwipedRow {
  readonly task: Task;
  readonly trashed: boolean;
  /** Whether a finger can select the row; not where selected rows are not shown. */
  readonly selectable?: boolean;
}

/** What swiping a row does. */
export class RowSwipes {
  /** Whether the screen is worked with a mouse, which drags rows; a finger swipes them instead. */
  static isMouse(): boolean {
    return window.matchMedia("(pointer: fine)").matches;
  }

  /** What a swipe can do to this task: nothing where it would make no sense. */
  static actionFor(
    { task, trashed, selectable }: SwipedRow,
    action: SwipeAction,
  ): SwipeAction {
    if (
      trashed ||
      (action === "complete" && task.uncompletable) ||
      ((action === "subTask" || action === "focus") &&
        task.completedAt !== null) ||
      (action === "select" && selectable === false)
    ) {
      return "none";
    }
    return action;
  }

  /** What a swipe's action is called while the row is pulled. */
  static nameOf(task: Task, action: SwipeAction): string {
    if (action === "complete" && task.completedAt !== null) {
      return "Reopen";
    }
    return (
      Preferences.swipeActions.find(({ value }) => value === action)?.label ??
      ""
    );
  }

  /** Do what a swipe across the task asks for. */
  static run(controller: Controller, task: Task, action: SwipeAction): void {
    switch (action) {
      case "complete":
        controller.run(
          new TaskActions(controller.context()).toggleComplete(task),
          task.completedAt === null ? "Completed task" : "Reopened task",
        );
        return;
      case "schedule":
        RowSwipes.#schedule(controller, task);
        return;
      case "focus": {
        const result = new BulkActions(controller.context()).toggleFocus([
          task,
        ]);
        if (result.ok) {
          controller.run(result.commands, result.label);
        }
        return;
      }
      case "subTask":
        RowTyping.addSubTask(controller, task);
        return;
      case "select":
        controller.selectTask(task.id);
        controller.toggleMark(task.id);
        return;
      case "delete":
        controller.run(
          new EntityActions(controller.context()).trash("task", task.id),
          "Deleted task",
        );
        return;
      case "none":
        return;
    }
  }

  /** Pick the date beside the row, or in the details of a task that has none. */
  static #schedule(controller: Controller, task: Task): void {
    if (!RowTyping.pickField(controller, task, "due", null)) {
      // Drawn at once, for its date to be there to open.
      flushSync(() => {
        controller.openTask(task.id);
      });
      Reach.field(".panel", "due");
    }
  }
}
