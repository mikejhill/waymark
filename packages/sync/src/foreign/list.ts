/** @file Lists from another task manager, in one shape whatever file they came from. */

import type { Due, Priority, Reminder } from "@waymark/core";

/** A comment on a task. */
export interface ForeignComment {
  readonly body: string;
  /** When it was written, or null when the file does not say. */
  readonly at: string | null;
}

/** A task. */
export interface ForeignTask {
  /** What other tasks in the list call it. */
  readonly id: string;
  readonly parentId: string | null;
  readonly title: string;
  readonly description: string;
  readonly section: string | null;
  readonly priority: Priority;
  readonly labels: readonly string[];
  readonly due: Due | null;
  readonly deadline: string | null;
  readonly durationMinutes: number | null;
  readonly reminders: readonly Reminder[];
  readonly uncompletable: boolean;
  /** When it was done, as the file says it; null while it is open. */
  readonly completedAt: string | null;
  readonly comments: readonly ForeignComment[];
}

/** A list with its tasks, parents before or after their children. */
export interface ForeignList {
  readonly name: string;
  /** The folder it was in, or null. */
  readonly folder: string | null;
  readonly description: string;
  /** Sections in order; those only tasks name come after these. */
  readonly sections: readonly string[];
  readonly tasks: readonly ForeignTask[];
}

/** What a file holds. */
export interface ForeignFile {
  readonly lists: readonly ForeignList[];
  /** How many of its lines could not be read. */
  readonly skipped: number;
}

/** Makes tasks as other apps describe them. */
export class ForeignTasks {
  /** A task with nothing but a title. */
  static plain(id: string, title: string): ForeignTask {
    return {
      id,
      parentId: null,
      title,
      description: "",
      section: null,
      priority: 4,
      labels: [],
      due: null,
      deadline: null,
      durationMinutes: null,
      reminders: [],
      uncompletable: false,
      completedAt: null,
      comments: [],
    };
  }

  /** Text with lines added below it, leaving out empty ones. */
  static below(text: string, lines: readonly string[]): string {
    return [text.trim(), ...lines].filter((line) => line !== "").join("\n");
  }
}
