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

/** A heading or a task that something can be under. */
interface Level {
  readonly stop: Exclude<Stop, { kind: "add" }>;
  /** Where it is among the stops. */
  readonly index: number;
  readonly isFolded: boolean;
  /** Whether something is under it, and in sight. */
  readonly isOpen: boolean;
}

/** Goes from stop to stop in a list: its tasks, the headings between them, and the add lines. */
export class ListTravel {
  /** How many tasks Page Up and Page Down go over. */
  static readonly #page = 10;
  readonly #scope: KeyScope;
  readonly #targets: KeyTargets;

  constructor(scope: KeyScope, targets: KeyTargets) {
    this.#scope = scope;
    this.#targets = targets;
  }

  /** Go some stops on or back from where the keys are; the ends stay. */
  move(step: number): void {
    const { stops } = this.#scope;
    const at = this.#at();
    ListTravel.#leaveControl();
    const index = at === -1 && step < 0 ? stops.length : at;
    this.#go(stops[Math.min(Math.max(index + step, 0), stops.length - 1)]);
  }

  /**
   * Go several tasks on or back, past headings and add lines; at the ends, to the last or first one.
   * @returns Whether there was one to go to; without one, the key scrolls what is left of the page.
   */
  turn(step: 1 | -1): boolean {
    const { stops } = this.#scope;
    const here = this.#at();
    // With nothing highlighted, Page Up starts at the end, as Up does.
    const at = here === -1 && step === -1 ? stops.length : here;
    const tasks = stops.flatMap((stop, index) =>
      stop.kind === "task" ? [index] : [],
    );
    const ahead =
      step === 1
        ? tasks.filter((index) => index > at)
        : tasks.filter((index) => index < at).reverse();
    const to = ahead[ListTravel.#page - 1] ?? ahead.at(-1);
    if (to === undefined) {
      return false;
    }
    ListTravel.#leaveControl();
    this.#go(stops[to]);
    return true;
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

  /**
   * What the keys are at, for a new task to go with it; nothing when no part of the list is highlighted.
   */
  spot(view: ResolvedView): AddSpot {
    const { pressed, stops } = this.#scope;
    const stop = stops[this.#focused()];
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
    // A task with two labels is in two groups, and the one it was pressed in is meant.
    const near = pressed.groupOf(task?.id ?? "");
    return {
      task,
      group: groups.find(({ key }) => key === near) ?? groups[0],
    };
  }

  /** Go one level out: hide what is under the heading or the task the keys are at, or else go to what it is under. */
  outward(): void {
    const at = this.#levelAt();
    if (at === null) {
      return;
    }
    if (at.isOpen) {
      this.#setFoldedAt(at.stop, true);
    } else {
      this.#go(this.#above(at.index) ?? at.stop);
    }
  }

  /** Go one level in: show what is under the heading or the task the keys are at, or else go to the first of it. */
  inward(): void {
    const at = this.#levelAt();
    if (at === null) {
      return;
    }
    if (at.isFolded) {
      this.#setFoldedAt(at.stop, false);
    } else if (at.isOpen) {
      const next = this.#scope.stops[at.index + 1];
      // An empty section has nothing to go to, and what follows is not in it.
      const within = at.stop.kind === "heading" ? at.stop.group.key : null;
      const isInside = next?.kind !== "heading" || next.group.within === within;
      this.#go(isInside ? next : at.stop);
    }
  }

  /** The heading or the task the keys are at, as a level; null for neither. */
  #levelAt(): Level | null {
    const { stops } = this.#scope;
    const heading = Headings.focused();
    const task =
      heading === null
        ? (this.#targets.focused() ?? this.#targets.take())
        : undefined;
    const index = stops.findIndex((stop) =>
      stop.kind === "heading"
        ? stop.group.key === heading
        : stop.kind === "task" && stop.task.id === task?.id,
    );
    const stop = stops[index];
    return stop === undefined || stop.kind === "add"
      ? null
      : { stop, index, ...ListTravel.#stateOf(stop, stops[index + 1]) };
  }

  /** Whether what is under a stop is hidden or shown, given the stop after it. */
  static #stateOf(
    stop: Level["stop"],
    next: Stop | undefined,
  ): Pick<Level, "isFolded" | "isOpen"> {
    if (stop.kind === "task") {
      const isParent = stop.isParent === true;
      const isFolded = isParent && stop.task.collapsed;
      return { isFolded, isOpen: isParent && !isFolded };
    }
    const { fold } = stop.group;
    const isFolded = fold?.folded === true;
    return {
      isFolded,
      isOpen: !isFolded && (fold !== undefined || next?.kind === "task"),
    };
  }

  /** What a stop is under: the task it is a sub-task of, or else the heading over it. */
  #above(index: number): Stop | undefined {
    const { stops } = this.#scope;
    const stop = stops[index];
    const before = stops.slice(0, Math.max(index, 0));
    if (stop?.kind === "heading") {
      return before.findLast(
        (each) =>
          each.kind === "heading" && each.group.key === stop.group.within,
      );
    }
    const parentId = stop?.kind === "task" ? stop.task.parentId : null;
    return (
      before.findLast(
        (each) => each.kind === "task" && each.task.id === parentId,
      ) ?? before.findLast(({ kind }) => kind === "heading")
    );
  }

  /** Hide or show what is under a heading or a task. */
  #setFoldedAt(stop: Level["stop"], folded: boolean): void {
    const { controller } = this.#scope;
    if (stop.kind === "heading") {
      this.#setFolded(stop.group, folded);
    } else {
      controller.run(
        new FoldActions(controller.context()).foldTask(stop.task.id, folded),
        null,
      );
    }
  }

  /** Give a stop the keys, and bring it into sight. */
  #go(stop: Stop | undefined): void {
    this.#scope.pressed.forget();
    this.#scope.controller.selectTask(
      stop?.kind === "task" ? stop.task.id : null,
    );
    if (stop?.kind === "task") {
      // The next key is for the task, not for the heading or the row left behind.
      Headings.leaveList();
      document
        .querySelector(`[data-task-id="${stop.task.id}"]`)
        ?.scrollIntoView({ block: "nearest" });
    } else if (stop?.kind === "add") {
      AddStops.land(stop.key);
    } else if (stop !== undefined) {
      Headings.land(stop.group.key);
    }
  }

  /** Where the keys are among the stops; -1 when nothing in the list is highlighted. */
  #at(): number {
    const { stops, visible, selected } = this.#scope;
    const here = this.#focused();
    if (here !== -1) {
      return here;
    }
    const taken = this.#targets.focused() ?? this.#targets.take();
    const task =
      taken !== undefined && visible.includes(taken) ? taken : selected;
    return stops.findIndex(
      (stop) => stop.kind === "task" && stop.task === task,
    );
  }

  /** The keys belong to the list from here on, not to the button pressed last. */
  static #leaveControl(): void {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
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
