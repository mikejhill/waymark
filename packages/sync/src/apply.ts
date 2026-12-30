/** @file Apply commands to a workspace state. The same code runs on the server and in clients (P3). */

import { ValidationError } from "@waymark/core";

import { Changes } from "./changes.ts";
import {
  Commands,
  type Command,
  type PutTarget,
  type TaskCommand,
  type UpdateTarget,
} from "./commands.ts";
import { Completion } from "./completion.ts";
import { Draft } from "./draft.ts";
import { CommandError } from "./errors.ts";
import { FocusMarks } from "./focus.ts";
import { Settling } from "./settling.ts";
import {
  WorkspaceStates,
  type Change,
  type EntityKind,
  type EntityMap,
  type WorkspaceState,
} from "./state.ts";
import { Trash } from "./trash.ts";
import { Validator } from "./validate.ts";

/** The result of applying one command. */
export interface Applied {
  readonly state: WorkspaceState;
  readonly changes: readonly Change[];
}

/** Runs a command on a draft of the workspace. */
export class CommandRunner {
  readonly #draft: Draft;
  readonly #completion: Completion;
  readonly #trash: Trash;

  constructor(draft: Draft) {
    this.#draft = draft;
    this.#completion = new Completion(draft);
    this.#trash = new Trash(draft);
  }

  /**
   * Apply one command.
   * @returns The new state and the entities it changed.
   * @throws CommandError when the command is invalid against this state; the state is unchanged.
   */
  static applyTo(state: WorkspaceState, command: Command): Applied {
    const draft = new Draft(state);
    try {
      new CommandRunner(draft).#run(command);
    } catch (error: unknown) {
      // Such as the next date of a task that repeats, past the last year there is.
      throw error instanceof ValidationError
        ? new CommandError("invalid", error.message)
        : error;
    }
    new Settling(draft).settleSubtasks(state);
    new Settling(draft).settleAssignees();
    new Validator(draft.state).check(draft.changes);
    if (
      WorkspaceStates.inboxOf(draft.state) === undefined &&
      WorkspaceStates.inboxOf(state) !== undefined
    ) {
      throw new CommandError("forbidden", "The Inbox cannot be removed");
    }
    return { state: draft.state, changes: draft.changes };
  }

  /** Remove keys whose value is undefined, so a partial update never clears a field by accident. */
  static #defined<T extends object>(changes: T): Partial<T> {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- what is left has the types it had
    return Object.fromEntries(
      Object.entries(changes).filter(([, value]) => value !== undefined),
    ) as Partial<T>;
  }

  /** Whether a setting is the focus of a day gone by, kept while offline and sent after a later day's. */
  #isPastFocus(
    { id, value }: { readonly id: string; readonly value?: string | undefined },
    at: string,
  ): boolean {
    const current = this.#draft.state.setting.get("focus");
    return (
      id === "focus" &&
      value !== undefined &&
      current !== undefined &&
      // Made later, an earlier day is on purpose, as after travelling west.
      at < current.updatedAt &&
      FocusMarks.isEarlier(value, current.value)
    );
  }

  /** Apply `put`. */
  #put(target: PutTarget): void {
    if (
      target.kind === "setting" &&
      this.#isPastFocus(target.value, target.value.updatedAt)
    ) {
      return;
    }
    this.#draft.set(Changes.of(target.kind, target.value.id, target.value));
  }

  /** Merge field changes into an entity of the same kind; the command schema guarantees the fields belong to it. */
  static #merge<K extends EntityKind>(
    current: EntityMap[K],
    changes: object,
    at: string,
  ): EntityMap[K] {
    return { ...current, ...CommandRunner.#defined(changes), updatedAt: at };
  }

  /** Apply `update`. */
  #update(target: UpdateTarget, at: string): void {
    const current = this.#draft.require(target.kind, target.id);
    if (
      target.kind === "setting" &&
      this.#isPastFocus({ id: target.id, value: target.changes.value }, at)
    ) {
      return;
    }
    this.#draft.set(
      Changes.of(
        target.kind,
        target.id,
        CommandRunner.#merge<UpdateTarget["kind"]>(current, target.changes, at),
      ),
    );
  }

  /** Run the command against a draft. */
  #run(command: Command): void {
    if (Commands.isOnTask(command)) {
      this.#runOnTask(command);
      return;
    }
    switch (command.type) {
      case "put":
        this.#put(command.target);
        return;
      case "update":
        this.#update(command.target, command.at);
        return;
      case "delete":
        this.#trash.delete(command.kind, command.entityId, command.at);
        return;
      case "restore":
        this.#trash.restore(command.kind, command.entityId, command.at);
        return;
      case "purge":
        this.#trash.purge(command.kind, command.entityId);
        return;
      case "react":
        this.#react(command);
        return;
    }
  }

  /** Run a command that completes, reopens, or moves on a task. */
  #runOnTask(command: TaskCommand): void {
    switch (command.type) {
      case "complete":
        this.#completion.complete(command);
        return;
      case "skip":
        this.#completion.skip(command);
        return;
      case "completeForever":
        this.#completion.completeTree(
          this.#draft.require("task", command.taskId),
          command.at,
        );
        return;
      case "uncomplete":
        this.#completion.uncomplete(command.taskId, command.at);
        return;
    }
  }

  /** Apply `react`: add or take back one person's reaction. The comment does not count as edited. */
  #react({
    commentId,
    userId,
    emoji,
    on,
  }: Extract<Command, { type: "react" }>): void {
    const comment = this.#draft.require("comment", commentId);
    const before = comment.reactions ?? [];
    const known = before.some((reaction) => reaction.emoji === emoji);
    const reactions = (known ? before : [...before, { emoji, userIds: [] }])
      .map((reaction) => {
        if (reaction.emoji !== emoji) {
          return reaction;
        }
        const others = reaction.userIds.filter((id) => id !== userId);
        return { emoji, userIds: on ? [...others, userId] : others };
      })
      .filter((reaction) => reaction.userIds.length > 0);
    this.#draft.set({
      kind: "comment",
      id: commentId,
      entity: { ...comment, reactions },
    });
  }
}
