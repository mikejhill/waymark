/** @file Which task or tasks a key is for. */

import type { Task } from "@waymark/core";

import type { ResolvedView } from "../workspace/index.ts";
import { AddStops } from "./add-stops.ts";
import type { Controller } from "./Controller.tsx";
import { GoingOn } from "./going-on.ts";
import { Headings } from "./headings.ts";
import type { Stop } from "./list-stops.ts";
import type { PressedRow } from "./PressedRow.tsx";
import { RowTyping } from "./row-work.ts";

/** What the keys have to do with: the list as it is, what is selected in it, and what is open. */
export interface KeyScope {
  readonly pressed: PressedRow;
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

/** Finds the task a key is for: the one that has the focus, the selected one, or the open one. */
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

  /** The sub-task the keys are at in the details, or else the selected one. */
  take(): Task | undefined {
    const { selected } = this.#scope;
    return (
      this.#inDetails() ??
      (selected !== undefined && KeyTargets.isDrawn(selected)
        ? selected
        : undefined)
    );
  }

  /** Highlight the open task as it closes, where the keys were at a sub-task that only its details show. */
  leaveDetails(): void {
    const { selected, openId, controller } = this.#scope;
    if (
      openId !== null &&
      selected !== undefined &&
      !KeyTargets.isListed(selected)
    ) {
      controller.selectTask(openId);
    }
  }

  /** The task to change. A deleted task can be opened, but only restoring it changes it. */
  takeToChange(): Task | undefined {
    const task = this.take();
    return task?.deletedAt === null ? task : undefined;
  }

  /** The task whose row has the focus, as after Tab. */
  focused(): Task | undefined {
    const { controller } = this.#scope;
    const row = document.activeElement?.closest<HTMLElement>("[data-task-id]");
    const id = row?.dataset["taskId"];
    if (id === undefined) {
      return undefined;
    }
    controller.selectTask(id);
    return controller.context().state.task.get(id);
  }

  /** The task whose field a key changes: the open one only when no other task is selected. */
  forField(): Task | undefined {
    return (
      this.takeToChange() ??
      (this.#scope.selected === undefined ? this.#openToChange() : undefined)
    );
  }

  /** What the focus is in that has a menu of its own; null when a key is for the selected task. */
  static menuPlace(): Element | "panel" | null {
    const focused = document.activeElement;
    return (
      focused?.closest<HTMLElement>(
        ".place-row, .team-heading, [data-heading-stop], [data-task-id]",
      ) ?? (focused?.closest(".panel") instanceof Element ? "panel" : null)
    );
  }

  /** Once tasks are completed, go on from the one closest to them if the highlighted one is among them. */
  goOnFrom(gone: readonly Task[]): void {
    const { selected } = this.#scope;
    if (gone.some(({ id }) => id === selected?.id)) {
      this.goOnAfter(gone);
    }
  }

  /** Once tasks leave the list, go on from the one closest to them. */
  goOnAfter(gone: readonly Task[]): void {
    const { stops, visible, controller } = this.#scope;
    const ids = new Set(gone.map(({ id }) => id));
    if (!visible.some(({ id }) => ids.has(id))) {
      this.#goOnInDetails(ids);
      return;
    }
    const next = GoingOn.after(stops, ids);
    // One place at a time: what had the focus is not what the next key is for.
    if (next !== undefined) {
      Headings.leaveList();
      document
        .querySelector(`.view [data-task-id="${CSS.escape(next.id)}"]`)
        ?.scrollIntoView({ block: "nearest" });
    }
    controller.selectTask(next?.id ?? null);
  }

  /** Go on from sub-tasks that only the details show. */
  #goOnInDetails(gone: ReadonlySet<string>): void {
    const { selected, controller } = this.#scope;
    const nextId = this.#nextInDetails(gone);
    const isHere = gone.has(this.#inDetails()?.id ?? "");
    controller.selectTask(nextId ?? selected?.id ?? null);
    if (isHere && nextId !== null) {
      // The next key is for what is highlighted, and not for the checkbox that was pressed.
      Headings.leaveList();
      RowTyping.focusInPanel(nextId);
    }
  }

  /** The id of what to go on from after sub-tasks that only the details show: another one, or else their task. */
  #nextInDetails(gone: ReadonlySet<string>): string | null {
    const { openId, controller } = this.#scope;
    const { state } = controller.context();
    const ids = [
      ...document.querySelectorAll<HTMLElement>(".panel [data-task-id]"),
    ].map((row) => row.dataset["taskId"] ?? "");
    const at = ids.findLastIndex((id) => gone.has(id));
    const isLeft = (id: string): boolean =>
      !gone.has(id) && state.task.get(id)?.completedAt === null;
    return at === -1
      ? null
      : (ids.slice(at + 1).find(isLeft) ??
          ids.slice(0, at).findLast(isLeft) ??
          openId);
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
