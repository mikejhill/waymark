/** @file A task written as one line. */

import { TaskLineText, type LineContext, type Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { assigneeName } from "./people.ts";

/** The full task line for a task, for editing as text (P8). */
export function taskLineOf(
  task: Task,
  state: WorkspaceState,
  context: LineContext,
): string {
  const project = state.project.get(task.projectId);
  const section =
    task.sectionId === null ? undefined : state.section.get(task.sectionId);
  return TaskLineText.format(
    {
      title: task.title,
      priority: task.priority,
      projectName:
        project === undefined || project.isInbox ? null : project.name,
      sectionName: section?.name ?? null,
      labels: task.labels,
      assigneeName: assigneeName(state, task),
      due: task.due,
      deadline: task.deadline,
      durationMinutes: task.durationMinutes,
      reminders: task.reminders ?? [],
      uncompletable: task.uncompletable,
    },
    context,
  );
}
