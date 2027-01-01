/** @file What the keys do with a task, or with several selected ones. */

import type { Priority, Task } from "@waymark/core";
import { flushSync } from "react-dom";

import {
  BulkActions,
  MoveActions,
  ViewContents,
  type BulkResult,
  type KeyedField,
} from "../workspace/index.ts";
import { KeyTargets, type KeyScope } from "./key-targets.ts";
import { PanelKeys } from "./panel-keys.ts";
import { Reach } from "./reach.ts";
import { RowTyping } from "./row-work.ts";

/** Does what a key asks for with the task it is for. */
export class TaskKeys {
  readonly #scope: KeyScope;
  readonly #targets: KeyTargets;

  constructor(scope: KeyScope, targets: KeyTargets) {
    this.#scope = scope;
    this.#targets = targets;
  }

  /** Open the task, or go into its details once it is open. */
  open(): void {
    const { openId, controller } = this.#scope;
    const task = this.#targets.focused() ?? this.#targets.take();
    if (task === undefined) {
      return;
    }
    if (task.id === openId) {
      PanelKeys.enter();
    } else {
      controller.openTask(task.id);
    }
  }

  /** Edit the title of the task where it is. */
  editTitle(): void {
    const { controller, pressed } = this.#scope;
    const task = this.#targets.focused() ?? this.#targets.take();
    if (task === undefined) {
      return;
    }
    if (task.deletedAt === null) {
      RowTyping.editTitle(controller, task, pressed.groupOf(task.id));
    } else {
      controller.notify("Restore this task to change it.");
    }
  }

  /** Add a sub-task to the selected task, as the bar does, or else to the one the key is for. */
  addSubTask(): void {
    const { controller, pressed, marked, clearMarks } = this.#scope;
    if (marked.length > 1) {
      controller.notify("Select one task to add a sub-task to it.");
      return;
    }
    const task =
      marked[0] ?? this.#targets.focused() ?? this.#targets.forField();
    if (task?.deletedAt === null) {
      clearMarks();
      RowTyping.addSubTask(controller, task, pressed.groupOf(task.id));
    }
  }

  /** Add a task right below the highlighted one. */
  addBelow(): void {
    const { controller, pressed } = this.#scope;
    const task = this.#targets.focused() ?? this.#targets.take();
    if (
      task !== undefined &&
      !RowTyping.addBelow(controller, task, pressed.groupOf(task.id))
    ) {
      controller.notify("A task cannot be added below this one.");
    }
  }

  /** Open the task as one line. */
  editAsText(): void {
    const { controller, setAsText } = this.#scope;
    const task = this.#targets.forField();
    if (task === undefined) {
      return;
    }
    const { state } = controller.context();
    if (!new ViewContents(state).areTakenBy(task.projectId)) {
      controller.notify("This task cannot be changed here.");
      return;
    }
    flushSync(() => {
      controller.openTask(task.id);
      setAsText(task.id);
    });
    // The line may have been open already, with the focus elsewhere.
    document.querySelector<HTMLElement>(".panel-line .capture-input")?.focus();
  }

  /** Go to a field of the task: beside its row, or in its details once it is open; of several tasks, to what the bar can change. */
  toField(field: KeyedField): void {
    const { marked, controller, openId, pressed } = this.#scope;
    if (marked.length > 0) {
      // A list being edited as text hides what is selected in it.
      if (marked.every((task) => KeyTargets.isListed(task))) {
        Reach.barField(field);
      }
      return;
    }
    const task = this.#targets.forField();
    // A review has a date field for its task, which keeps the time and the repeat.
    const isReviewed =
      document.activeElement?.closest(".review") instanceof Element;
    if (task === undefined || (isReviewed && Reach.field(".review", field))) {
      return;
    }
    if (
      task.id !== openId &&
      RowTyping.pickField(controller, task, field, pressed.groupOf(task.id))
    ) {
      return;
    }
    this.#openNow(task);
    if (!Reach.field(".panel", field)) {
      controller.notify(
        Reach.whyAbsent(controller.context().state, task, field),
      );
    }
  }

  /** Open the menu of what has the focus, or else of the task. */
  openMenu(): void {
    const at = KeyTargets.menuPlace();
    if (at === "panel") {
      Reach.panelMenu();
      return;
    }
    // What has the focus comes first, whatever is selected elsewhere.
    const task =
      at === null ? (this.#scope.marked[0] ?? this.#targets.take()) : undefined;
    Reach.menu(task?.id ?? null);
  }

  /** Select the task together with others, or take it out. */
  mark(): void {
    const task = this.#targets.takeToChange();
    if (task !== undefined) {
      this.#scope.controller.toggleMark(task.id);
    }
  }

  /** Complete the task, or all that are selected. */
  complete(): void {
    this.#remove((actions, tasks) => actions.complete(tasks));
  }

  /** Ask on which earlier day the task was done, or all that are selected, in the menu that has it. */
  completeOn(): void {
    const { controller, marked } = this.#scope;
    const task = marked[0] ?? this.#targets.forField();
    if (task === undefined) {
      return;
    }
    const tasks = marked.length > 0 ? marked : [task];
    if (!BulkActions.mayComplete(tasks)) {
      controller.notify("There is nothing left to complete here.");
      return;
    }
    if (!Reach.doneEarlier(task.id)) {
      controller.notify("This task cannot be changed here.");
    }
  }

  /** Delete the task, or all that are selected. */
  delete(): void {
    this.#remove((actions, tasks) => actions.delete(tasks));
  }

  /** Put the task in the focus of today or take it out, or all that are selected. */
  toggleFocus(): void {
    this.#change(this.#targets.forField(), (actions, tasks) =>
      actions.toggleFocus(tasks),
    );
  }

  /** Give the task a priority, or all that are selected. */
  setPriority(priority: Priority): void {
    this.#change(this.#targets.forField(), (actions, tasks) =>
      actions.setPriority(tasks, priority),
    );
  }

  /** Move the task up or down by one place. */
  moveBy(step: -1 | 1): void {
    const { controller } = this.#scope;
    const task = this.#targets.takeToChange();
    if (task !== undefined) {
      controller.run(
        new MoveActions(controller.context()).byOne(task, step),
        "Moved task",
        { silent: true },
      );
    }
  }

  /** Make the task a sub-task of the one above it. */
  indent(): void {
    const { controller } = this.#scope;
    const task = this.#targets.takeToChange();
    if (task !== undefined) {
      controller.run(
        new MoveActions(controller.context()).indent(task),
        "Made a sub-task",
      );
    }
  }

  /** Take the task out of the one it is under. */
  outdent(): void {
    const { controller } = this.#scope;
    const task = this.#targets.takeToChange();
    if (task !== undefined) {
      controller.run(
        new MoveActions(controller.context()).outdent(task),
        "Moved out of the parent task",
      );
    }
  }

  /** Open a task and draw it at once, for its fields to be there. */
  #openNow(task: Task): void {
    flushSync(() => {
      this.#scope.controller.openTask(task.id);
    });
  }

  /** Make a change that takes tasks out of the list, and go on from the one after them. */
  #remove(
    build: (actions: BulkActions, tasks: readonly Task[]) => BulkResult,
  ): void {
    const changed = this.#change(this.#targets.takeToChange(), build);
    if (changed.length > 0) {
      this.#targets.goOnAfter(changed);
    }
  }

  /** Change all the selected tasks, or else the one a key is for; returns those that were changed. */
  #change(
    one: Task | undefined,
    build: (actions: BulkActions, tasks: readonly Task[]) => BulkResult,
  ): readonly Task[] {
    const { marked, controller, clearMarks } = this.#scope;
    const aimed = one === undefined ? [] : [one];
    const targets = (marked.length > 0 ? marked : aimed).filter(
      (task) => task.deletedAt === null && KeyTargets.isDrawn(task),
    );
    const result = build(new BulkActions(controller.context()), targets);
    if (
      targets.length === 0 ||
      !result.ok ||
      !controller.run(result.commands, result.label)
    ) {
      return [];
    }
    clearMarks();
    return targets;
  }
}
