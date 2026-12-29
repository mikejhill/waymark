/** @file Going through a list with the keys, and folding what is in it. */

import {
  FoldActions,
  type AddSpot,
  type ResolvedView,
  type TaskGroup,
} from "../workspace/index.ts";
import { AddStops } from "./add-stops.ts";
import { Headings } from "./headings.ts";
import type { KeyScope, KeyTargets } from "./key-targets.ts";
import type { Stop } from "./list-stops.ts";

/** Goes from stop to stop in a list: its tasks, the headings between them, and the add lines. */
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
    const here = pointing.taskId === null ? this.#focused() : -1;
    const taken = this.#targets.take();
    const task =
      taken !== undefined && visible.includes(taken) ? taken : selected;
    // The keys belong to the list from here on, not to the button pressed last.
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const at =
      here === -1
        ? stops.findIndex((stop) => stop.kind === "task" && stop.task === task)
        : here;
    const index = at === -1 && step < 0 ? stops.length : at;
    this.#go(stops[Math.min(Math.max(index + step, 0), stops.length - 1)]);
  }

  /** Once a section is gone, go on from the next one, or from what was before it. */
  goOnAfterSection(id: string): void {
    const { stops } = this.#scope;
    const at = stops.findIndex(
      (stop) => stop.kind === "heading" && stop.group.key === id,
    );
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

  /** The project whose heading has the focus, on a page with several; null for none. */
  projectAt(): string | null {
    return this.#groupOf(Headings.focused() ?? "")?.projectId ?? null;
  }

  /** What the keys are at, for a new task to go with it; nothing when no part of the list is highlighted. */
  spot(view: ResolvedView): AddSpot {
    const { pointing, stops } = this.#scope;
    const stop = pointing.taskId === null ? stops[this.#focused()] : undefined;
    if (stop?.kind === "heading") {
      return { group: stop.group };
    }
    if (stop?.kind === "add") {
      return { group: view.groups.find(({ key }) => key === stop.key) };
    }
    const task = this.#targets.take();
    const groups = view.groups.filter(
      ({ nodes, fold }) =>
        fold?.folded !== true &&
        nodes.some((node) => node.task.id === task?.id),
    );
    // A task with two labels is in two groups, and the one it was pointed at in is meant.
    const near = pointing.groupOf(task?.id ?? "");
    return {
      task,
      group: groups.find(({ key }) => key === near) ?? groups[0],
    };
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
    this.#scope.pointing.forget();
    this.#scope.controller.selectTask(
      stop?.kind === "task" ? stop.task.id : null,
    );
    if (stop?.kind === "task") {
      document
        .querySelector(`[data-task-id="${stop.task.id}"]`)
        ?.scrollIntoView({ block: "nearest" });
    } else if (stop?.kind === "add") {
      AddStops.land(stop.key);
    } else if (stop !== undefined) {
      Headings.land(stop.group.key);
    }
  }

  /** Where the heading or add line that the focus is in is among the stops; -1 for none. */
  #focused(): number {
    const heading = Headings.around();
    const line = AddStops.around();
    return this.#scope.stops.findIndex(
      (stop) =>
        (stop.kind === "heading" && stop.group.key === heading) ||
        (stop.kind === "add" && stop.key === line),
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
