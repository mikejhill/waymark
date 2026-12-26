/** @file What a line says otherwise than the task it stood for. */

import type { Task } from "@waymark/core";

import type { TaskPlace } from "./list-entries.ts";
import type { PlannedTask, TaskEntry } from "./list-plan.ts";

/** The fields a task line and its description set. */
export type LineFields = Pick<
  Task,
  | "title"
  | "priority"
  | "labels"
  | "assigneeId"
  | "due"
  | "deadline"
  | "durationMinutes"
  | "reminders"
  | "uncompletable"
  | "description"
>;

/** Compares lines with the tasks they stood for. */
export class LineComparison {
  /** What each field is called where changes are listed. */
  static readonly fieldNames: Readonly<Record<keyof LineFields, string>> = {
    title: "title",
    due: "date",
    durationMinutes: "duration",
    deadline: "deadline",
    priority: "priority",
    labels: "labels",
    assigneeId: "assignee",
    reminders: "reminders",
    uncompletable: "checkbox",
    description: "description",
  };

  /** Whether two places are the same. */
  static samePlace(a: TaskPlace, b: TaskPlace): boolean {
    return (
      a.projectId === b.projectId &&
      a.parentId === b.parentId &&
      a.sectionId === b.sectionId
    );
  }

  /** Where someone else put a task after the text was opened, when the text does not move it. */
  static movedMeanwhile(
    task: Task | undefined,
    entry: TaskEntry | undefined,
    meant: TaskPlace,
  ): TaskPlace | null {
    if (
      task === undefined ||
      entry === undefined ||
      LineComparison.samePlace(task, entry.place) ||
      !LineComparison.samePlace(meant, entry.place)
    ) {
      return null;
    }
    const { parentId, projectId, sectionId } = task;
    return { parentId, projectId, sectionId };
  }

  /** Whether something is there and not in the trash. */
  static isLive(
    entity: { readonly deletedAt: string | null } | undefined,
  ): boolean {
    return entity?.deletedAt === null;
  }

  /** A count with its noun, or nothing for none. */
  static some(count: number, noun: string, after = ""): string[] {
    return count === 0
      ? []
      : [`${String(count)} ${noun}${count === 1 ? "" : "s"}${after}`];
  }

  /** An entry's description as its lines are read back. */
  static asTyped({ description }: TaskEntry): string {
    return description.replaceAll("\r\n", "\n");
  }

  /** Whether a line says what its entry said. */
  static isAsShown(line: PlannedTask["line"], entry: TaskEntry): boolean {
    return (
      line.text === entry.text &&
      line.description === LineComparison.asTyped(entry) &&
      line.depth === entry.depth
    );
  }

  /** Whether a task is written under the same task as before, or else in the same section. */
  static isWhereItWas({ entry, place, away }: PlannedTask): boolean {
    return (
      entry !== undefined &&
      (away ||
        (place.parentId === null
          ? LineComparison.samePlace(place, entry.place)
          : place.parentId === entry.place.parentId))
    );
  }
}
