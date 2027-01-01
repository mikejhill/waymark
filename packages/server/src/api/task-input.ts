/** @file What a request says about a task. */

import type { Due, Task, TaskDraft } from "@waymark/core";
import type { Command, Spot, WorkspaceState } from "@waymark/sync";
import type { z } from "zod";

import { Finder } from "./finder.ts";
import type { ApiSchemas } from "./schemas.ts";

/** What a date in words says: the date, and how long when it gives a range. */
export interface When {
  readonly due?: Due | null;
  readonly durationMinutes?: number;
}

/** The fields that were sent, with the ones left out removed. */
export type Sent<T> = { [K in keyof T]?: Exclude<T[K], undefined> };

/** A place as it was asked for: left out means no change, null means none. */
export interface Wanted {
  readonly projectId: string | undefined;
  readonly sectionId: string | null | undefined;
  readonly parentId: string | null | undefined;
}

/** Reads what a request says about a task. */
export class TaskInput {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** A draft holding only a title, taken as it is. */
  static plainDraft(title: string): TaskDraft {
    return {
      title,
      priority: null,
      projectName: null,
      sectionName: null,
      labels: [],
      assigneeName: null,
      due: null,
      deadline: null,
      durationMinutes: null,
      reminders: [],
      uncompletable: false,
      tokens: [],
    };
  }

  /** The changes that were sent, without the ones left out. */
  static sent<T extends object>(changes: T): Sent<T> {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- only undefined values were taken out
    return Object.fromEntries(
      Object.entries(changes).filter(([, value]) => value !== undefined),
    ) as Sent<T>;
  }

  /** What was written in the line, with the fields that were sent on top. */
  static merged(
    written: TaskDraft,
    input: z.output<typeof ApiSchemas.newTask>,
    when: When,
  ): TaskDraft {
    const { priority, labels, deadline, durationMinutes } = input;
    return {
      ...written,
      ...TaskInput.sent({ priority, labels, deadline }),
      ...when,
      ...TaskInput.sent({ durationMinutes }),
    };
  }

  /**
   * Every label a task should have after a change, or undefined when its labels stay as they are.
   * Those it keeps stay as they are written, which in a shared project may be someone else's way.
   * @param task the task before the change.
   * @param input what was sent.
   * @param named the labels that were sent to set or add, as they are written in the account.
   */
  static labelsAfter(
    task: Task,
    input: Pick<
      z.output<typeof ApiSchemas.taskChanges>,
      "labels" | "addLabels" | "removeLabels"
    >,
    named: readonly string[],
  ): readonly string[] | undefined {
    const { labels, addLabels, removeLabels } = input;
    if (labels !== undefined) {
      return named;
    }
    if (addLabels === undefined && removeLabels === undefined) {
      return undefined;
    }
    const has = new Set(task.labels.map((name) => name.toLowerCase()));
    const removed = new Set(removeLabels?.map((name) => name.toLowerCase()));
    return [
      ...task.labels,
      ...named.filter((name) => !has.has(name.toLowerCase())),
    ].filter((name) => !removed.has(name.toLowerCase()));
  }

  /** The command with its new task given to someone. */
  static assignedTo(command: Command, assigneeId: string | null): Command {
    return command.type === "put" && command.target.kind === "task"
      ? {
          ...command,
          target: {
            ...command.target,
            value: { ...command.target.value, assigneeId },
          },
        }
      : command;
  }

  /**
   * The project and section a new task was sent to; null where the line decides.
   * @throws HttpError when one of the ids, or the parent's, names nothing.
   */
  placeFor({
    projectId,
    sectionId,
    parentId,
  }: z.output<typeof ApiSchemas.newTask>): {
    readonly projectId: string | null;
    readonly sectionId: string | null;
  } {
    if (typeof parentId === "string") {
      new Finder(this.#state).find("task", parentId);
    }
    if (typeof sectionId === "string") {
      const section = new Finder(this.#state).find("section", sectionId);
      return { projectId: section.projectId, sectionId };
    }
    if (projectId !== undefined) {
      new Finder(this.#state).find("project", projectId);
    }
    return { projectId: projectId ?? null, sectionId: null };
  }

  /** Where a task should move, or null when it stays. The closest place named wins. */
  spotFor(task: Task, wanted: Wanted): Spot | null {
    const { projectId, sectionId, parentId } = wanted;
    if (typeof parentId === "string") {
      const parent = new Finder(this.#state).find("task", parentId);
      return {
        projectId: parent.projectId,
        sectionId: parent.sectionId,
        parentId,
      };
    }
    if (typeof sectionId === "string") {
      const section = new Finder(this.#state).find("section", sectionId);
      return { projectId: section.projectId, sectionId, parentId: null };
    }
    if (projectId !== undefined && projectId !== task.projectId) {
      new Finder(this.#state).find("project", projectId);
      return { projectId, sectionId: null, parentId: null };
    }
    return sectionId === undefined && parentId === undefined
      ? null
      : {
          projectId: task.projectId,
          sectionId: sectionId === null ? null : task.sectionId,
          parentId: null,
        };
  }
}
