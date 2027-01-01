/** @file Where the line of a new task is kept while it is unfinished, and how to get back to it. */

import { Dates, type PlainDate } from "@waymark/core";

import { Routes, type AddPlace, type ViewRef } from "../workspace/index.ts";

/** Where a new task is typed. */
type LinePlace =
  | { readonly kind: "quickAdd" }
  | { readonly kind: "spoken" }
  | { readonly kind: "view"; readonly ref: ViewRef }
  | { readonly kind: "subTask" | "below"; readonly taskId: string };

/** A day, and the minutes into it; null for the day as a whole. */
export interface DayTime {
  readonly date: PlainDate;
  readonly minutes: number | null;
}

/** Names the places new tasks are typed in. */
export class NewTaskKeys {
  static readonly quickAdd = "quick-add";
  static readonly #list = "list/";
  static readonly #calendar = "calendar/";
  static readonly #subTask = "sub-task/";
  static readonly #below = "below/";
  static readonly #spoken = "spoken/";
  /** What stands between a list and a place in it, which no address has. */
  static readonly #between = "|";

  /** The line at the end of a list, or of a project or section in it: with its own list, as that decides where the task goes, and on which day. */
  static inList(ref: ViewRef, place: AddPlace | undefined): string {
    const list = NewTaskKeys.#list + Routes.hashOf(ref);
    return place === undefined
      ? list
      : `${list}${NewTaskKeys.#between}${place.sectionId ?? place.projectId}`;
  }

  /** The line of a calendar, for the day and the time that were pressed. */
  static inCalendar(ref: ViewRef, { date, minutes }: DayTime): string {
    const time = minutes === null ? "" : `@${String(minutes)}`;
    return `${NewTaskKeys.#calendar}${Routes.hashOf(ref)}${NewTaskKeys.#between}${Dates.format(date)}${time}`;
  }

  /** The day and the time of a line in a view's calendar; null for any other line. */
  static timeOf(key: string, ref: ViewRef): DayTime | null {
    const start = `${NewTaskKeys.#calendar}${Routes.hashOf(ref)}${NewTaskKeys.#between}`;
    const [day = "", time] = key.startsWith(start)
      ? key.slice(start.length).split("@")
      : [];
    const minutes = time === undefined ? null : Number(time);
    const isTime =
      minutes === null ||
      (Number.isInteger(minutes) && minutes >= 0 && minutes < 1440);
    return Dates.isDate(day) && isTime
      ? { date: Dates.parse(day), minutes }
      : null;
  }

  /** The next sub-task of a task, wherever it is typed. */
  static ofSubTask(taskId: string): string {
    return NewTaskKeys.#subTask + taskId;
  }

  /** The next task below another in a list. */
  static below(taskId: string): string {
    return NewTaskKeys.#below + taskId;
  }

  /** Tasks that were spoken at once and not added yet: each time by itself, so that none takes the place of others. */
  static ofSpoken(id: string): string {
    return NewTaskKeys.#spoken + id;
  }

  /** Whether a key is that of spoken tasks. */
  static isSpoken(key: string): boolean {
    return key.startsWith(NewTaskKeys.#spoken);
  }

  /** A line that had to make room: like that of a task that is gone, it goes on in quick add. */
  static setAside(at: number): string {
    return NewTaskKeys.ofSubTask(`set-aside-${String(at)}`);
  }

  /** Where a line was typed; null when it is not that of a new task. */
  static placeOf(key: string): LinePlace | null {
    if (key === NewTaskKeys.quickAdd) {
      return { kind: "quickAdd" };
    }
    if (NewTaskKeys.isSpoken(key)) {
      return { kind: "spoken" };
    }
    if (key.startsWith(NewTaskKeys.#subTask)) {
      return {
        kind: "subTask",
        taskId: key.slice(NewTaskKeys.#subTask.length),
      };
    }
    if (key.startsWith(NewTaskKeys.#below)) {
      return { kind: "below", taskId: key.slice(NewTaskKeys.#below.length) };
    }
    const prefix = [NewTaskKeys.#list, NewTaskKeys.#calendar].find((each) =>
      key.startsWith(each),
    );
    if (prefix === undefined) {
      return null;
    }
    const [hash = ""] = key.slice(prefix.length).split(NewTaskKeys.#between);
    return { kind: "view", ref: Routes.viewOf(hash) };
  }
}
