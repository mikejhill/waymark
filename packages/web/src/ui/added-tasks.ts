/** @file Adding a task that was typed, with the files that go along, and opening it when that was asked for. */

import type { Attachment } from "@waymark/core";
import type { Command } from "@waymark/sync";

import { CommentActions } from "../workspace/index.ts";
import type { Controller, RunOptions } from "./Controller.tsx";
import { PanelKeys } from "./panel-keys.ts";

/** What was said about a new task besides what it is. */
interface Extra {
  readonly files: readonly Attachment[];
  /** Whether to go on in its details. */
  readonly open: boolean;
}

/** Adds typed tasks. */
export class AddedTasks {
  /**
   * Add a task. Its files are in its first comment, as all files are in comments.
   * @param controller - Runs the commands.
   * @param commands - Add the task, which is the first that they put, and its sub-tasks.
   * @param extra - What was said besides.
   * @param extra.files - What goes along.
   * @param extra.open - Whether to go on in its details.
   * @param options - How it is announced.
   * @returns Whether it was added.
   */
  static run(
    controller: Controller,
    commands: readonly Command[],
    { files, open }: Extra,
    options?: RunOptions,
  ): boolean {
    const id = AddedTasks.#idIn(commands);
    const withFiles =
      id === null
        ? []
        : new CommentActions(controller.context()).add(
            { kind: "task", id },
            "",
            files,
          );
    const isAdded = controller.run(
      [...commands, ...withFiles],
      "Added task",
      options,
    );
    if (isAdded && open && id !== null) {
      controller.openTask(id);
      // The keys go on in its details, and not in the line that it was typed in.
      setTimeout(() => {
        PanelKeys.enter();
      });
    }
    return isAdded;
  }

  /** The id of the first task that commands add. */
  static #idIn(commands: readonly Command[]): string | null {
    for (const command of commands) {
      if (command.type === "put" && command.target.kind === "task") {
        return command.target.value.id;
      }
    }
    return null;
  }
}
