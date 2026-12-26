/** @file Renaming and deleting labels: tasks hold a label's name, so they change along with it. */

import type { Label, Task } from "@waymark/core";

import { Access } from "../access.ts";
import type { Command } from "../commands.ts";
import type { WorkspaceState } from "../state.ts";
import type { ActionContext } from "./action-context.ts";
import { Lookup } from "./entities.ts";
import { EntityActions } from "./entity-actions.ts";
import { TaskActions } from "./task-actions.ts";

/** Finds where a label is used. */
export class LabelUses {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Whether two labels have one name, whatever its case. */
  static isNamed(name: string, label: { readonly name: string }): boolean {
    return name.toLowerCase() === label.name.toLowerCase();
  }

  /**
   * The tasks that have a label and that the user may change. Where a team and the user both
   * have a label with one name, the team's is the one on the team's own tasks.
   */
  tasksLabeled(label: Label): Task[] {
    const namesakes = Lookup.live(this.#state.label).filter(
      (other) => other.id !== label.id && LabelUses.isNamed(other.name, label),
    );
    const others = new Set(namesakes.map((other) => other.teamId ?? null));
    const own = label.teamId ?? null;
    const isMeant = (task: Task): boolean => {
      const teamId = this.#state.project.get(task.projectId)?.teamId ?? null;
      // Elsewhere the user's own label comes first, and a team's only when it is the one there is.
      return (
        teamId === own ||
        (own === null ? !others.has(teamId) : others.size === 0)
      );
    };
    return Lookup.live(this.#state.task).filter(
      (task) =>
        task.labels.some((name) => LabelUses.isNamed(name, label)) &&
        isMeant(task) &&
        this.#mayChange(task.projectId),
    );
  }

  /** Whether the user may change a project's tasks. */
  #mayChange(projectId: string): boolean {
    const role = new Access(this.#state).roleOf(projectId, this.#state.userId);
    return role === null || role === "owner" || role === "editor";
  }
}

/** Makes the commands that change labels everywhere they are used. */
export class LabelActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands giving a label another name, also on the tasks that have it. */
  rename(label: Label, name: string): Command[] {
    return [
      new EntityActions(this.#context).update({
        kind: "label",
        id: label.id,
        changes: { name },
      }),
      ...new LabelUses(this.#context.state)
        .tasksLabeled(label)
        .flatMap((task) =>
          new TaskActions(this.#context).update(task, {
            labels: [
              ...new Set(
                task.labels.map((each) =>
                  LabelUses.isNamed(each, label) ? name : each,
                ),
              ),
            ],
          }),
        ),
    ];
  }

  /** Commands moving a label to the trash, and taking it off the tasks that have it. */
  delete(label: Label): Command[] {
    return [
      ...new LabelUses(this.#context.state)
        .tasksLabeled(label)
        .flatMap((task) =>
          new TaskActions(this.#context).update(task, {
            labels: task.labels.filter(
              (name) => !LabelUses.isNamed(name, label),
            ),
          }),
        ),
      ...new EntityActions(this.#context).trash("label", label.id),
    ];
  }
}
