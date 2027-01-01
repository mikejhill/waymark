/** @file Which task the keys go on from once others leave the list: the one that is closest to them (P5). */

import type { Task } from "@waymark/core";

import type { Stop } from "./list-stops.ts";

/** A task in the list, and the heading it stands under. */
interface Place {
  readonly task: Task;
  /** The number of headings before it. */
  readonly part: number;
}

/** Finds the task to go on from. */
export class GoingOn {
  /**
   * The task to highlight after some are completed or deleted. It stays as close as it can: another
   * sub-task of the same task, then that task itself, then the section, then the project, and only then
   * the rest of the list. In each of them the next one comes first, and then the one before.
   * @param stops - The list as it was while they were in it.
   * @param gone - The ids of the tasks that leave; what is under them goes along.
   */
  static after(
    stops: readonly Stop[],
    gone: ReadonlySet<string>,
  ): Task | undefined {
    const places = GoingOn.#placesIn(stops);
    const at = places.findLastIndex(({ task }) => gone.has(task.id));
    const from = places[at];
    if (from === undefined) {
      return undefined;
    }
    const leaving = GoingOn.#withThoseUnder(places, gone);
    const stays = ({ task }: Place): boolean =>
      !leaving.has(task.id) && task.completedAt === null;
    const after = places.slice(at + 1).filter(stays);
    const before = places.slice(0, at).filter(stays).reverse();
    const hasHeadings = stops.some(({ kind }) => kind === "heading");
    const near = (isNear: (place: Place) => boolean): Place | undefined =>
      after.find(isNear) ?? before.find(isNear);
    const { parentId, projectId, sectionId } = from.task;
    const isOnTop = ({ task }: Place): boolean =>
      !places.some((other) => other.task.id === task.parentId);
    return (
      (parentId === null
        ? undefined
        : (near(({ task }) => task.parentId === parentId) ??
          near(({ task }) => task.id === parentId))) ??
      near(
        (place) =>
          place.part === from.part &&
          place.task.projectId === projectId &&
          place.task.sectionId === sectionId &&
          isOnTop(place),
      ) ??
      near(
        (place) =>
          place.part === from.part &&
          // Without headings all tasks are in one part, which says nothing.
          (hasHeadings || place.task.projectId === projectId) &&
          isOnTop(place),
      ) ??
      near((place) => place.task.projectId === projectId && isOnTop(place)) ??
      after[0] ??
      before[0]
    )?.task;
  }

  /** The tasks among the stops, each with the part of the list it is in. */
  static #placesIn(stops: readonly Stop[]): readonly Place[] {
    let part = 0;
    return stops.flatMap((stop) => {
      if (stop.kind === "heading") {
        part += 1;
      }
      return stop.kind === "task" ? [{ task: stop.task, part }] : [];
    });
  }

  /** The ids of some tasks and of all that is under them; in a list, what is under a task comes after it. */
  static #withThoseUnder(
    places: readonly Place[],
    tasks: ReadonlySet<string>,
  ): ReadonlySet<string> {
    const ids = new Set(tasks);
    for (const { task } of places) {
      if (task.parentId !== null && ids.has(task.parentId)) {
        ids.add(task.id);
      }
    }
    return ids;
  }
}
