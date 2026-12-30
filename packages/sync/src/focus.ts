/** @file What a person chose to focus on today. It is theirs alone, and ends with the day. */

import { Dates, type PlainDate, type Setting, type Task } from "@waymark/core";
import { z } from "zod/mini";

import { Schemas } from "./schemas.ts";
import type { WorkspaceState } from "./state.ts";

/** A day, and what stands for each task chosen for it. */
type FocusDay = z.infer<typeof FocusMarks.schema>;

/** Reads and writes the `focus` setting: a day, and the tasks chosen for it. */
export class FocusMarks {
  /** The longest that the setting may become; the server takes 8192. */
  static readonly #longest = 8000;
  /** Why more is not taken. */
  static readonly tooMuch = "That is too much to focus on in one day.";
  /** What the setting holds, as JSON. */
  static readonly schema = z.object({
    day: Schemas.isoDate,
    marks: z.array(z.string()),
    /** Set once the first choice of the day is undone: nothing was chosen or turned down. */
    open: z.optional(z.boolean()),
  });

  /** What each setting says, read once, as lists ask once a row. */
  static readonly #read = new WeakMap<Setting, FocusDay | null>();

  readonly #state: WorkspaceState;
  readonly #day: string;

  /** Reads the marks of a day, which is over for the account when its date is. */
  constructor(state: WorkspaceState, today: PlainDate) {
    this.#state = state;
    this.#day = Dates.format(today);
  }

  /**
   * What stands for a task. It counts how often the task was completed, so that a repeating one
   * leaves the focus once it is done for the day.
   */
  static #markOf({ id, completionCount }: Task): string {
    return `${id}/${String(completionCount)}`;
  }

  /** The id of the task a mark is for, which may have a slash in it too. */
  static #idIn(mark: string): string {
    return mark.slice(0, mark.lastIndexOf("/"));
  }

  /** Whether a mark is for a task as it is now. One that does not repeat comes back when it is reopened. */
  static #isFor(mark: string, task: Task): boolean {
    if (task.deletedAt !== null) {
      return false;
    }
    return (task.due?.recurrence ?? null) === null
      ? task.completedAt === null && FocusMarks.#idIn(mark) === task.id
      : mark === FocusMarks.#markOf(task);
  }

  /** The tasks chosen for the day, by id. */
  ids(): ReadonlySet<string> {
    return new Set(this.#tasks().map(({ id }) => id));
  }

  /** Whether a task was chosen for the day, and is still to be done. */
  has(task: Task): boolean {
    return (
      this.#kept()?.marks.some((mark) => FocusMarks.#isFor(mark, task)) === true
    );
  }

  /** Whether anything was chosen or turned down on the day, after which nothing is suggested. */
  isSettled(): boolean {
    const kept = this.#kept();
    return kept !== null && kept.open !== true;
  }

  /** Whether one value of the setting is for a day before another's. */
  static isEarlier(value: string, than: string): boolean {
    const day = FocusMarks.#parse(value)?.day;
    const other = FocusMarks.#parse(than)?.day;
    return day !== undefined && other !== undefined && day < other;
  }

  /** Whether a value of the setting is short enough to keep. */
  static fits(value: string): boolean {
    return value.length <= FocusMarks.#longest;
  }

  /**
   * The value that takes back a change. It is for the same day, so that it never puts an earlier
   * day's focus in the place of a later one.
   */
  static undone(before: string | null, after: string): string {
    const day = FocusMarks.#parse(after)?.day;
    return before !== null && FocusMarks.#parse(before)?.day === day
      ? before
      : JSON.stringify({ day, marks: [], open: true });
  }

  /** The setting's value with tasks put in the focus or taken out. */
  valueWith(tasks: readonly Task[], focused: boolean): string {
    const changed = new Set(tasks.map(({ id }) => id));
    const kept = this.#tasks().filter(({ id }) => !changed.has(id));
    const marks = (focused ? [...kept, ...tasks] : kept).map((task) =>
      FocusMarks.#markOf(task),
    );
    return JSON.stringify({ day: this.#day, marks });
  }

  /** The chosen tasks that are still as they were, in the order they were chosen. */
  #tasks(): Task[] {
    return (this.#kept()?.marks ?? []).flatMap((mark) => {
      const task = this.#state.task.get(FocusMarks.#idIn(mark));
      return task !== undefined && FocusMarks.#isFor(mark, task) ? [task] : [];
    });
  }

  /** What was kept for the day, or null when nothing was. */
  #kept(): FocusDay | null {
    const saved = this.#state.setting.get("focus");
    if (saved?.deletedAt !== null) {
      return null;
    }
    const kept = FocusMarks.#dayIn(saved);
    return kept?.day === this.#day ? kept : null;
  }

  /** What a setting says; null when it cannot be read. */
  static #dayIn(saved: Setting): FocusDay | null {
    const known = FocusMarks.#read.get(saved);
    if (known !== undefined) {
      return known;
    }
    const day = FocusMarks.#parse(saved.value);
    FocusMarks.#read.set(saved, day);
    return day;
  }

  /** Read the setting's text. */
  static #parse(text: string): FocusDay | null {
    try {
      const value: unknown = JSON.parse(text);
      return FocusMarks.schema.safeParse(value).data ?? null;
    } catch {
      return null;
    }
  }
}
