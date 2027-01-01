/** @file What is typed in a list without opening a task: its title, a sub-task under it, or a task below it (P1). */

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
import type { RowWork } from "./RowWork.tsx";

/** Begins to type in rows. */
export class RowTyping {
  /** The group of the rows in an open task's details. */
  static readonly panel = "panel";

  /** Edit the title of a task in its row; where it has none, as in a calendar, in its details. */
  static editTitle(
    controller: Controller,
    task: Task,
    near: string | null,
    caret?: number,
  ): void {
    if (!new People(controller.context().state).mayEdit(task.projectId)) {
      controller.notify("You can view this task but not edit it.");
      return;
    }
    const group = RowTyping.#groupOf(task.id, near);
    if (group !== null) {
      controller.workOn({ kind: "title", taskId: task.id, group, caret });
      return;
    }
    flushSync(() => {
      controller.openTask(task.id);
    });
    Reach.field(".panel", "title");
  }

  /**
   * What a press on the title of a task does: it edits the title, and a tap opens the task, as a phone
   * would cover half the list with its keyboard. What cannot be edited opens too.
   */
  static press(
    controller: Controller,
    task: Task,
    group: string | null,
    press: { readonly event: MouseEvent; readonly isTap: boolean },
  ): void {
    const mayEdit =
      task.deletedAt === null &&
      new People(controller.context().state).mayEdit(task.projectId);
    if (mayEdit && (!press.isTap || group === RowTyping.panel)) {
      RowTyping.editTitle(
        controller,
        task,
        group,
        RowTyping.#caretAt(press.event, task.title),
      );
    } else {
      controller.openTask(task.id);
    }
  }

  /** Where in a title it was pressed; undefined when that was beside it. */
  static #caretAt(
    { clientX, clientY }: MouseEvent,
    title: string,
  ): number | undefined {
    // Older browsers put the caret at the end.
    const at =
      "caretPositionFromPoint" in document
        ? document.caretPositionFromPoint(clientX, clientY)
        : null;
    if (!(at?.offsetNode instanceof Text)) {
      return undefined;
    }
    // A title with marks is drawn in parts, without the signs.
    const part = at.offsetNode.parentElement?.dataset["at"];
    if (part !== undefined) {
      return Number(part) + at.offset;
    }
    return at.offsetNode.data === title ? at.offset : undefined;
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
    RowTyping.#typeIn(controller, { kind: "subTask", taskId: task.id, group });
  }

  /**
   * Add a task right below another in a list, in the same place.
   * @returns Whether that can be done here: not where the task has no row, or takes no tasks beside it.
   */
  static addBelow(
    controller: Controller,
    task: Task,
    near: string | null = null,
  ): boolean {
    const { state } = controller.context();
    const group =
      RowTyping.#groupOf(task.id, near) ??
      RowTyping.#inOf(
        document.querySelector(
          `.view [data-in][data-task-id="${CSS.escape(task.id)}"]`,
        ),
      );
    if (
      group === null ||
      task.deletedAt !== null ||
      task.completedAt !== null ||
      !new ViewContents(state).areTakenBy(task.projectId)
    ) {
      return false;
    }
    if (group === RowTyping.panel) {
      RowTyping.#pressAdd();
      return true;
    }
    controller.selectTask(task.id);
    RowTyping.#typeIn(controller, { kind: "below", taskId: task.id, group });
    return true;
  }

  /** Draw a line in a list and go to it. */
  static #typeIn(controller: Controller, work: RowWork): void {
    // Drawn at once: a phone only shows its keyboard for a field that a tap goes to itself.
    flushSync(() => {
      controller.workOn(work);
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

  /** Take the keys from the row of a sub-task in the open task, as another page comes beside it. */
  static leavePanel(): void {
    const row = document.activeElement?.closest(".panel [data-task-id]");
    if (
      row instanceof Element &&
      document.activeElement instanceof HTMLElement
    ) {
      document.activeElement.blur();
    }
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
