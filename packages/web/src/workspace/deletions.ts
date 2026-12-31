/** @file What a person is asked before a project, label, or other place is deleted. */

import {
  CommandRunner,
  Lookup,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { BulkActions } from "./bulk.ts";

/** Says what else goes, or changes, when something is deleted. */
export class Deletions {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /**
   * What the commands do besides deleting what was picked, or null when that is all.
   * @param commands - What deletes it.
   * @param projects - How many projects were picked themselves.
   */
  effectOf(commands: readonly Command[], projects = 0): string | null {
    let after = this.#state;
    for (const command of commands) {
      ({ state: after } = CommandRunner.applyTo(after, command));
    }
    const { tasks, labeled } = this.#tasksOf(after);
    const inside = this.#projectsGone(after) - projects;
    const along = [
      ...(inside > 0
        ? [`${String(inside)} ${inside === 1 ? "project" : "projects"}`]
        : []),
      ...(tasks > 0 ? [BulkActions.countOf(tasks)] : []),
    ].join(" and ");
    const said = [
      ...(along === "" ? [] : [`This also deletes ${along}.`]),
      ...(labeled > 0
        ? [`This also changes ${BulkActions.countOf(labeled)}.`]
        : []),
    ].join(" ");
    return said === "" ? null : said;
  }

  /** How many tasks to do are deleted, and how many stay and lose a label. */
  #tasksOf(after: WorkspaceState): {
    readonly tasks: number;
    readonly labeled: number;
  } {
    const open = [...this.#state.task.values()].filter(
      ({ deletedAt, completedAt }) =>
        deletedAt === null && completedAt === null,
    );
    const stay = open.filter(
      ({ id }) => after.task.get(id)?.deletedAt === null,
    );
    const labeled = stay.filter(
      ({ id, labels }) => after.task.get(id)?.labels.length !== labels.length,
    );
    return { tasks: open.length - stay.length, labeled: labeled.length };
  }

  /** How many projects are deleted. */
  #projectsGone(after: WorkspaceState): number {
    return (
      Lookup.live(this.#state.project).length -
      Lookup.live(after.project).length
    );
  }
}
