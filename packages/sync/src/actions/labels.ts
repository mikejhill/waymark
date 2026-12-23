/** @file Renaming and deleting labels: tasks hold a label's name, so they change along with it. */

import type { Label, Task } from "@waymark/core";

import { roleOf } from "../access.js";
import type { Command } from "../commands.js";
import type { WorkspaceState } from "../state.js";
import {
  trash,
  updateCommand,
  updateTask,
  type ActionContext,
} from "./actions.js";
import { live } from "./entities.js";

/** Whether two labels have one name, whatever its case. */
function isNamed(name: string, label: { readonly name: string }): boolean {
  return name.toLowerCase() === label.name.toLowerCase();
}

/** Whether the user may change a project's tasks. */
function mayChange(state: WorkspaceState, projectId: string): boolean {
  const role = roleOf(state, projectId, state.userId);
  return role === null || role === "owner" || role === "editor";
}

/**
 * The tasks that have a label and that the user may change. Where a team and the user both
 * have a label with one name, the team's is the one on the team's own tasks.
 */
export function tasksLabeled(state: WorkspaceState, label: Label): Task[] {
  const namesakes = live(state.label).filter(
    (other) => other.id !== label.id && isNamed(other.name, label),
  );
  const others = new Set(namesakes.map((other) => other.teamId ?? null));
  const own = label.teamId ?? null;
  const isMeant = (task: Task): boolean => {
    const teamId = state.project.get(task.projectId)?.teamId ?? null;
    // Elsewhere the user's own label comes first, and a team's only when it is the one there is.
    return (
      teamId === own || (own === null ? !others.has(teamId) : others.size === 0)
    );
  };
  return live(state.task).filter(
    (task) =>
      task.labels.some((name) => isNamed(name, label)) &&
      isMeant(task) &&
      mayChange(state, task.projectId),
  );
}

/** Commands giving a label another name, also on the tasks that have it. */
export function renameLabel(
  context: ActionContext,
  label: Label,
  name: string,
): Command[] {
  return [
    updateCommand(context, { kind: "label", id: label.id, changes: { name } }),
    ...tasksLabeled(context.state, label).flatMap((task) =>
      updateTask(context, task, {
        labels: [
          ...new Set(
            task.labels.map((each) => (isNamed(each, label) ? name : each)),
          ),
        ],
      }),
    ),
  ];
}

/** Commands moving a label to the trash, and taking it off the tasks that have it. */
export function deleteLabel(context: ActionContext, label: Label): Command[] {
  return [
    ...tasksLabeled(context.state, label).flatMap((task) =>
      updateTask(context, task, {
        labels: task.labels.filter((name) => !isNamed(name, label)),
      }),
    ),
    ...trash(context, "label", label.id),
  ];
}
