/** @file Puts the user's name to what a command does. */

import type { Comment, Task } from "@waymark/core";

import type { Command } from "./commands.ts";
import type { WorkspaceState } from "./state.ts";

/** Puts a user's name to what a command does. */
export class CommandSigner {
  readonly #state: WorkspaceState;
  readonly #userId: string;

  constructor(state: WorkspaceState, userId: string) {
    this.#state = state;
    this.#userId = userId;
  }

  /**
   * Put the user's name to what a command does: who wrote a comment, gave out a task, or
   * reacted. What the command itself says about that is never believed.
   */
  sign(command: Command): Command {
    switch (command.type) {
      case "put":
        return this.#put(command);
      case "update":
        return this.#update(command);
      case "react":
        return { ...command, userId: this.#userId };
      case "delete":
      case "restore":
      case "purge":
      case "complete":
      case "completeForever":
      case "uncomplete":
        return command;
    }
  }

  /** A comment as its author wrote it: nobody can claim another author, or others' reactions. */
  #comment(value: Comment): Comment {
    const before = this.#state.comment.get(value.id);
    return before === undefined
      ? { ...value, authorId: this.#userId, reactions: undefined }
      : { ...value, authorId: before.authorId, reactions: before.reactions };
  }

  /** Who gave a task to its assignee: the user when they change it, else whoever did before. */
  #assignerFor(
    before: Task | undefined,
    assigneeId: string | null,
  ): string | null | undefined {
    if (assigneeId === (before?.assigneeId ?? null)) {
      return before?.assignerId;
    }
    return assigneeId === null ? null : this.#userId;
  }

  /** A `put` command with who wrote the comment or gave out the task. */
  #put(command: Extract<Command, { type: "put" }>): Command {
    const { target } = command;
    if (target.kind === "comment") {
      const value = this.#comment(target.value);
      return { ...command, target: { kind: "comment", value } };
    }
    if (target.kind === "task") {
      const { value } = target;
      const assignerId = this.#assignerFor(
        this.#state.task.get(value.id),
        value.assigneeId ?? null,
      );
      return {
        ...command,
        target: { kind: "task", value: { ...value, assignerId } },
      };
    }
    return command;
  }

  /** An `update` command with who gave out the task, when it does. */
  #update(command: Extract<Command, { type: "update" }>): Command {
    const { target } = command;
    if (target.kind !== "task") {
      return command;
    }
    const { assigneeId } = target.changes;
    const before = this.#state.task.get(target.id);
    const assignerId =
      assigneeId === undefined
        ? undefined
        : this.#assignerFor(before, assigneeId);
    const changes = { ...target.changes, assignerId };
    return { ...command, target: { ...target, changes } };
  }
}
