/** @file What a person is asked before a project, label, or other place is deleted. */

import {
  CommandRunner,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { BulkActions } from "./bulk.ts";

/** Says what else goes, or changes, when something is deleted. */
export class Deletions {
  /** What is counted besides tasks, in the order it is named, and what each is called. */
  static readonly #nouns = [
    ["project", "project"],
    ["folder", "folder"],
    ["label", "label"],
    ["view", "filter"],
    ["template", "template"],
  ] as const;

  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /**
   * What the commands do besides deleting what was picked, or null when that is all.
   * @param commands - What deletes it.
   * @param picked - The ids of what was picked itself.
   */
  effectOf(
    commands: readonly Command[],
    picked: readonly string[],
  ): string | null {
    let after = this.#state;
    for (const command of commands) {
      ({ state: after } = CommandRunner.applyTo(after, command));
    }
    const along = Deletions.#listed([
      ...Deletions.#nouns.map(([kind, noun]) =>
        Deletions.#countOf(
          [...this.#state[kind].values()].filter(
            ({ id, deletedAt }) =>
              deletedAt === null &&
              after[kind].get(id)?.deletedAt !== null &&
              !picked.includes(id),
          ).length,
          noun,
        ),
      ),
      ...this.#tasksGone(after),
    ]);
    const labeled = this.#labelsLost(after);
    const said = [
      ...(along === "" ? [] : [`This also deletes ${along}.`]),
      ...(labeled > 0
        ? [`This also changes ${BulkActions.countOf(labeled)}.`]
        : []),
    ].join(" ");
    return said === "" ? null : said;
  }

  /** "3 labels", or nothing for none. */
  static #countOf(count: number, noun: string): string {
    return count === 0
      ? ""
      : `${String(count)} ${noun}${count === 1 ? "" : "s"}`;
  }

  /** "1 project, 2 labels, and 3 tasks". */
  static #listed(parts: readonly string[]): string {
    return new Intl.ListFormat("en-US").format(
      parts.filter((part) => part !== ""),
    );
  }

  /** How many tasks are deleted: those to do, and those that are done. */
  #tasksGone(after: WorkspaceState): string[] {
    const gone = [...this.#state.task.values()].filter(
      ({ id, deletedAt }) =>
        deletedAt === null && after.task.get(id)?.deletedAt !== null,
    );
    const done = gone.filter(({ completedAt }) => completedAt !== null).length;
    return [
      Deletions.#countOf(gone.length - done, "task"),
      Deletions.#countOf(done, "completed task"),
    ];
  }

  /** How many tasks stay and lose a label. */
  #labelsLost(after: WorkspaceState): number {
    return [...this.#state.task.values()].filter(
      ({ id, deletedAt, labels }) => {
        const left = after.task.get(id);
        return (
          deletedAt === null &&
          left?.deletedAt === null &&
          left.labels.length !== labels.length
        );
      },
    ).length;
  }
}
