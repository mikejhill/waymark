/** @file Which task or tasks a key is for. */

import type { Task } from "@waymark/core";

import type { ResolvedView } from "../workspace/index.ts";
import { AddStops } from "./add-stops.ts";
import type { Controller } from "./Controller.tsx";
import { Headings } from "./headings.ts";
import type { Stop } from "./list-stops.ts";
import type { Pointing } from "./Pointing.tsx";

/** What the keys have to do with: the list as it is, what is selected in it, and what is open. */
export interface KeyScope {
  readonly pointing: Pointing;
  readonly view: ResolvedView;
  /** What the arrows go through: the tasks, the headings between them, and the add lines. */
  readonly stops: readonly Stop[];
  readonly visible: readonly Task[];
  readonly selected: Task | undefined;
  readonly marked: readonly Task[];
  readonly clearMarks: () => void;
  readonly controller: Controller;
  readonly openId: string | null;
  /** Edit a task as one line. */
  readonly setAsText: (id: string) => void;
}

/** Finds the task a key is for: the one pointed at, the selected one, or the open one. */
export class KeyTargets {
  readonly #scope: KeyScope;

  constructor(scope: KeyScope) {
    this.#scope = scope;
  }

  /** Whether a task has a row in the list itself, and not only in the open task's details. */
  static isListed(task: Task): boolean {
    const id = CSS.escape(task.id);
    return document.querySelector(`.view [data-task-id="${id}"]`) !== null;
  }

  /** Whether a task is shown, in the list or in the details. */
  static isDrawn(task: Task): boolean {
    const id = CSS.escape(task.id);
    return (
      document.querySelector(
        `[data-task-id="${id}"], [data-open-task="${id}"]`,
      ) !== null
    );
  }

  /** Take the focus from another task's row, pressed earlier, so that Enter is not for that one. */
  static #leaveFocusOf(taskId: string): void {
    const focused = document.activeElement;
    const row = focused?.closest<HTMLElement>("[data-task-id]");
    if (
      focused instanceof HTMLElement &&
      row?.dataset["taskId"] !== undefined &&
      row.dataset["taskId"] !== taskId
    ) {
      focused.blur();
    }
  }

  /**
   * The task the pointer was last on, or else the sub-task the keys are at in the details, or else
   * the selected one. Using a key on it selects it. A task
   * that is pointed at but cannot be changed, such as a deleted one, takes the key for nothing:
   * it was not meant for another.
   */
  take(): Task | undefined {
    const { pointing, visible, selected, controller } = this.#scope;
    const id = pointing.taskId;
    pointing.clear();
    if (id === null) {
      const part = this.#inDetails();
      if (part !== undefined) {
        return part;
      }
      return selected !== undefined && KeyTargets.isDrawn(selected)
        ? selected
        : undefined;
    }
    KeyTargets.#leaveFocusOf(id);
    const task = controller.context().state.task.get(id);
    const pointed =
      visible.find((each) => each.id === id) ??
      (task?.deletedAt === null && task.completedAt === null
        ? task
        : undefined);
    if (pointed !== undefined) {
      controller.selectTask(pointed.id);
    }
    return pointed;
  }

  /** The task to change. A deleted task can be opened, but only restoring it changes it. */
  takeToChange(): Task | undefined {
    const task = this.take();
    return task?.deletedAt === null ? task : undefined;
  }

  /** The task whose row Tab went to, unless the pointer has been on another since. */
  focused(): Task | undefined {
    const { pointing, controller } = this.#scope;
    const row = document.activeElement?.closest<HTMLElement>("[data-task-id]");
    const id = row?.dataset["taskId"];
    if (id === undefined || pointing.taskId !== null) {
      return undefined;
    }
    controller.selectTask(id);
    return controller.context().state.task.get(id);
  }

  /** The task whose field a key changes: the open one only when no other task is pointed at or selected. */
  forField(): Task | undefined {
    const { pointing, selected } = this.#scope;
    const aimed = pointing.taskId !== null || selected !== undefined;
    return this.takeToChange() ?? (aimed ? undefined : this.#openToChange());
  }

  /** What the focus is in that has a menu of its own; null when a key is for the task pointed at or selected. */
  menuPlace(): Element | "panel" | null {
    const focused = document.activeElement;
    const at =
      focused?.closest<HTMLElement>(
        ".place-row, .team-heading, [data-heading-stop], [data-task-id]",
      ) ?? null;
    if (this.#scope.pointing.taskId === null) {
      return (
        at ?? (focused?.closest(".panel") instanceof Element ? "panel" : null)
      );
    }
    // The pointer has been on a task since the focus came to another, or to its details.
    return at?.dataset["taskId"] === undefined ? at : null;
  }

  /** Once tasks leave the list, go on from the one after them. */
  goOnAfter(gone: readonly Task[]): void {
    const { visible, selected, controller } = this.#scope;
    const last = visible.findLastIndex((task) => gone.includes(task));
    if (last === -1) {
      controller.selectTask(selected?.id ?? null);
      return;
    }
    const stays = (task: Task): boolean => !gone.includes(task);
    const next =
      visible.slice(last + 1).find(stays) ??
      visible.slice(0, last).findLast(stays);
    // One place at a time: a section that had the focus is not what the next key is for.
    if (next !== undefined) {
      Headings.leave();
    }
    controller.selectTask(next?.id ?? null);
  }

  /** The sub-task the keys are at in the details of the open task. */
  #inDetails(): Task | undefined {
    const row = document.activeElement?.closest<HTMLElement>(
      ".panel [data-task-id]",
    );
    const { state } = this.#scope.controller.context();
    return state.task.get(row?.dataset["taskId"] ?? "");
  }

  /** The open task, for keys that change one of its fields when nothing is selected. */
  #openToChange(): Task | undefined {
    const { openId, controller } = this.#scope;
    const task =
      // On a section or an add line, a key is not for a task beside it.
      openId === null ||
      Headings.focused() !== null ||
      AddStops.around() !== null
        ? undefined
        : controller.context().state.task.get(openId);
    return task?.deletedAt === null && KeyTargets.isDrawn(task)
      ? task
      : undefined;
  }
}
