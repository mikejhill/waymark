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
  /** What the setting holds, as JSON. */
  static readonly schema = z.object({
    day: Schemas.isoDate,
    marks: z.array(z.string()),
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

  /** Whether a mark is for a task as it is now. One that does not repeat comes back when it is reopened. */
  static #isFor(mark: string, task: Task): boolean {
    if (task.deletedAt !== null) {
      return false;
    }
    return (task.due?.recurrence ?? null) === null
      ? task.completedAt === null && mark.startsWith(`${task.id}/`)
      : mark === FocusMarks.#markOf(task);
  }

  /** The tasks chosen for the day, by id. */
  ids(): ReadonlySet<string> {
    return new Set(this.#tasks().map(({ id }) => id));
  }

  /** Whether a task was chosen for the day, and is still to be done. */
  has(task: Task): boolean {
    return (
      this.#marks()?.some((mark) => FocusMarks.#isFor(mark, task)) === true
    );
  }

  /** Whether anything was chosen or turned down on the day, after which nothing is suggested. */
  isSettled(): boolean {
    return this.#marks() !== null;
  }

  /** Whether one value of the setting is for a day before another's. */
  static isEarlier(value: string, than: string): boolean {
    const day = FocusMarks.#parse(value)?.day;
    const other = FocusMarks.#parse(than)?.day;
    return day !== undefined && other !== undefined && day < other;
  }

  /** Whether some tasks can all be in the focus at once. */
  static fits(tasks: readonly Task[]): boolean {
    return (
      JSON.stringify(tasks.map((task) => FocusMarks.#markOf(task))).length <
      FocusMarks.#longest - 100
    );
  }

  /** The setting's value with tasks put in the focus or taken out; the oldest go when there are too many. */
  valueWith(tasks: readonly Task[], focused: boolean): string {
    const changed = new Set(tasks.map(({ id }) => id));
    const kept = this.#tasks().filter(({ id }) => !changed.has(id));
    const marks = (focused ? [...kept, ...tasks] : kept).map((task) =>
      FocusMarks.#markOf(task),
    );
    const write = (): string => JSON.stringify({ day: this.#day, marks });
    while (write().length > FocusMarks.#longest) {
      marks.shift();
    }
    return write();
  }

  /** The chosen tasks that are still as they were, in the order they were chosen. */
  #tasks(): Task[] {
    return (this.#marks() ?? []).flatMap((mark) => {
      const task = this.#state.task.get(mark.slice(0, mark.lastIndexOf("/")));
      return task !== undefined && FocusMarks.#isFor(mark, task) ? [task] : [];
    });
  }

  /** What was kept for the day, or null when nothing was. */
  #marks(): readonly string[] | null {
    const saved = this.#state.setting.get("focus");
    if (saved?.deletedAt !== null) {
      return null;
    }
    const kept = FocusMarks.#dayIn(saved);
    return kept?.day === this.#day ? kept.marks : null;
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
