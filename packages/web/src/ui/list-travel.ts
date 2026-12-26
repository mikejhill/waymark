/** @file Going through a list with the keys, and folding what is in it. */

import type { Task } from "@waymark/core";

import { FoldActions, type TaskGroup } from "../workspace/index.ts";
import { Headings } from "./headings.ts";
import type { KeyScope, KeyTargets } from "./key-targets.ts";
import type { Stop } from "./list-stops.ts";

/** Goes from stop to stop in a list: its tasks, and the headings between them. */
export class ListTravel {
  readonly #scope: KeyScope;
  readonly #targets: KeyTargets;

  constructor(scope: KeyScope, targets: KeyTargets) {
    this.#scope = scope;
    this.#targets = targets;
  }

  /** Go some stops on or back from where the keys are; the ends stay. */
  move(step: number): void {
    const { pointing, stops, visible, selected } = this.#scope;
    const heading = pointing.taskId === null ? Headings.around() : null;
    const taken = this.#targets.take();
    const task =
      taken !== undefined && visible.includes(taken) ? taken : selected;
    // The keys belong to the list from here on, not to the button pressed last.
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const fromEnd = heading === null && task === undefined && step < 0;
    const index = fromEnd
      ? stops.length
      : this.#indexOf(heading, heading === null ? task : undefined);
    this.#go(stops[Math.min(Math.max(index + step, 0), stops.length - 1)]);
  }

  /** Once a section is gone, go on from the next one, or from what was before it. */
  goOnAfterSection(id: string): void {
    const { stops } = this.#scope;
    const at = this.#indexOf(id, undefined);
    this.#go(
      stops.slice(at + 1).find(({ kind }) => kind === "heading") ??
        stops[at - 1],
    );
  }

  /**
   * Do something with the section whose heading has the focus. Another heading has nothing to rename,
   * move, or delete.
   * @returns Whether a heading has the focus, so that the key is not for a task.
   */
  withSection(work: (id: string) => void): boolean {
    const key = Headings.focused();
    if (key === null) {
      return false;
    }
    const id = this.#groupOf(key)?.sectionId ?? null;
    if (id !== null) {
      work(id);
    }
    return true;
  }

  /** Fold or unfold what is under the heading that has the focus; returns whether one has. */
  toggleHeading(): boolean {
    const key = Headings.focused();
    if (key === null) {
      return false;
    }
    const group = this.#groupOf(key);
    if (group !== undefined) {
      this.#setFolded(group, group.fold?.folded !== true);
    }
    return true;
  }

  /** Hide or show what is under the heading or the task the keys are at. */
  fold(folded: boolean): void {
    const { pointing, stops, controller } = this.#scope;
    const heading = this.#groupOf(Headings.focused() ?? "");
    if (heading !== undefined && pointing.taskId === null) {
      this.#setFolded(heading, folded);
      return;
    }
    const task = this.#targets.focused() ?? this.#targets.take();
    const isParent = stops.some(
      (stop) =>
        stop.kind === "task" &&
        stop.task.id === task?.id &&
        stop.isParent === true,
    );
    if (task !== undefined && isParent) {
      controller.run(
        new FoldActions(controller.context()).foldTask(task.id, folded),
        null,
      );
    }
  }

  /** Give a stop the keys, and bring it into sight. */
  #go(stop: Stop | undefined): void {
    this.#scope.controller.selectTask(
      stop?.kind === "task" ? stop.task.id : null,
    );
    if (stop?.kind === "task") {
      document
        .querySelector(`[data-task-id="${stop.task.id}"]`)
        ?.scrollIntoView({ block: "nearest" });
    } else if (stop !== undefined) {
      Headings.land(stop.group.key);
    }
  }

  /** Where a heading or a task is among the stops. */
  #indexOf(heading: string | null, task: Task | undefined): number {
    return this.#scope.stops.findIndex((stop) =>
      stop.kind === "heading" ? stop.group.key === heading : stop.task === task,
    );
  }

  /** The group whose heading has a key. */
  #groupOf(key: string): TaskGroup | undefined {
    return this.#scope.stops
      .flatMap((stop) => (stop.kind === "heading" ? [stop.group] : []))
      .find((group) => group.key === key);
  }

  /** Hide or show what is under a heading. */
  #setFolded(group: TaskGroup, folded: boolean): void {
    const { controller } = this.#scope;
    controller.run(
      new FoldActions(controller.context()).foldGroup(group, folded),
      null,
    );
  }
}
