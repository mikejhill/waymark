/** @file What is typed in a list without opening a task: its title, or a sub-task under it (P1). */

import type { Task } from "@waymark/core";
import { flushSync } from "react-dom";

import {
  FoldActions,
  People,
  ViewContents,
  type KeyedField,
} from "../workspace/index.ts";
import type { Controller } from "./Controller.tsx";
import { Reach } from "./reach.ts";

/** Begins to type in rows. */
export class RowTyping {
  /** The group of the rows in an open task's details. */
  static readonly panel = "panel";

  /** Edit the title of a task in its row; where it has none, as in a calendar, in its details. */
  static editTitle(
    controller: Controller,
    task: Task,
    near: string | null,
  ): void {
    if (!new People(controller.context().state).mayEdit(task.projectId)) {
      controller.notify("You can read this task, but not change it.");
      return;
    }
    const group = RowTyping.#groupOf(task.id, near);
    if (group !== null) {
      controller.workOn({ kind: "title", taskId: task.id, group });
      return;
    }
    flushSync(() => {
      controller.openTask(task.id);
    });
    Reach.field(".panel", "title");
  }

  /** Add a sub-task under the row of a task; where it has none, or from its details, there. */
  static addSubTask(
    controller: Controller,
    task: Task,
    near: string | null = null,
  ): void {
    const context = controller.context();
    if (!new ViewContents(context.state).areTakenBy(task.projectId)) {
      controller.notify("Sub-tasks cannot be added to this task.");
      return;
    }
    const group = RowTyping.#groupOf(task.id, near);
    // One line at a time: with the task open, its details have it.
    if (
      group === null ||
      group === RowTyping.panel ||
      document.querySelector(`[data-open-task="${CSS.escape(task.id)}"]`) !==
        null
    ) {
      flushSync(() => {
        controller.openTask(task.id);
      });
      RowTyping.#pressAdd();
      return;
    }
    // What is added would not be seen under a folded task.
    const unfold = new FoldActions(context).foldTask(task.id, false);
    if (unfold.length > 0) {
      controller.run(unfold, null);
    }
    controller.selectTask(task.id);
    // Drawn at once: a phone only shows its keyboard for a field that a tap goes to itself.
    flushSync(() => {
      controller.workOn({ kind: "subTask", taskId: task.id, group });
    });
    // A line left unfinished is there already, and does not take the focus by itself.
    document
      .querySelector<HTMLElement>(".view .new-sub-task .capture-input")
      ?.focus();
  }

  /**
   * Pick one field of a task beside its row, without opening the task.
   * @returns Whether that can be done here: not where the task has no row, nor in its own details.
   */
  static pickField(
    controller: Controller,
    task: Task,
    field: KeyedField,
    near: string | null,
  ): boolean {
    const group = RowTyping.#groupOf(task.id, near);
    if (group === null) {
      return false;
    }
    flushSync(() => {
      controller.workOn({ kind: "field", taskId: task.id, group, field });
    });
    if (!Reach.field(".row-field", field)) {
      controller.workOn(null);
      controller.notify(
        Reach.whyAbsent(controller.context().state, task, field),
      );
    }
    return true;
  }

  /** Give the keys back to the row of a sub-task in the open task. */
  static focusInPanel(taskId: string): void {
    document
      .querySelector<HTMLElement>(
        `.panel [data-task-id="${CSS.escape(taskId)}"] .task-body`,
      )
      ?.focus();
  }

  /** Open the line for a sub-task in the open task, or go on in it. */
  static #pressAdd(): void {
    const line = document.querySelector<HTMLElement>(
      ".panel .new-sub-task .capture-input",
    );
    if (line === null) {
      document.querySelector<HTMLElement>(".panel .add-button")?.click();
    } else {
      line.focus();
    }
  }

  /** The group of the row a task has: the one with the focus, the one that is meant, or else the first in the list. */
  static #groupOf(taskId: string, near: string | null): string | null {
    const rows = `[data-in][data-task-id="${CSS.escape(taskId)}"]`;
    const { activeElement } = document;
    const focused = activeElement?.closest<HTMLElement>(rows);
    if (focused instanceof HTMLElement) {
      return RowTyping.#inOf(focused);
    }
    if (activeElement?.closest(".panel") instanceof Element) {
      return null;
    }
    return near ?? RowTyping.#inOf(document.querySelector(`.view ${rows}`));
  }

  /** The group a row says it is in. */
  static #inOf(row: Element | null): string | null {
    return row?.getAttribute("data-in") ?? null;
  }
}
