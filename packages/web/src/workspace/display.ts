/** @file A task written as one line. */

import { TaskLineText, type LineContext, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { People } from "./people.ts";

/** Writes tasks as lines that can be typed. */
export class TaskLines {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The full task line for a task, for editing as text (P8). */
  of(task: Task, context: LineContext): string {
    const project = this.#state.project.get(task.projectId);
    const section =
      task.sectionId === null
        ? undefined
        : this.#state.section.get(task.sectionId);
    return TaskLineText.format(
      {
        title: task.title,
        priority: task.priority,
        projectName:
          project === undefined || project.isInbox ? null : project.name,
        sectionName: section?.name ?? null,
        labels: task.labels,
        assigneeName: new People(this.#state).assigneeName(task),
        due: task.due,
        deadline: task.deadline,
        durationMinutes: task.durationMinutes,
        reminders: task.reminders ?? [],
        uncompletable: task.uncompletable,
      },
      context,
    );
  }
}
