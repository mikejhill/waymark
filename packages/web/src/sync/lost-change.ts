/** @file Changes that could not be kept, in words the user can act on. */

import type { Command, EntityKind, WorkspaceState } from "@waymark/sync";

/** A change that the server, or the state it is in now, does not allow. */
export interface LostChange {
  readonly id: string;
  /** Its words, or empty when it has none of its own. */
  readonly text: string;
  readonly reason: string;
}

/** Describes changes the server did not take. */
export class LostChanges {
  /** Describe a saved command that this version cannot read, by whatever words it holds. */
  static unreadable(command: object, reason: string): LostChange {
    const { id, target } = command as { id?: unknown; target?: unknown };
    const { value, changes } = (target ?? {}) as {
      value?: object;
      changes?: object;
    };
    return {
      id: String(id),
      text: LostChanges.#wordsIn(value ?? changes ?? {}),
      reason,
    };
  }

  /** Describe a command that could not be kept. */
  static of(
    state: WorkspaceState,
    command: Command,
    reason: string,
  ): LostChange {
    return {
      id: command.id,
      text: LostChanges.#textOf(state, command),
      reason,
    };
  }

  /** The words in a command's fields, a line each, the title first. */
  static #wordsIn(fields: object): string {
    const known = new Map<string, unknown>(Object.entries(fields));
    return ["title", "name", "body", "description"]
      .map((name) => known.get(name))
      .filter((value) => typeof value === "string" && value !== "")
      .join("\n");
  }

  /** The kind and id of what a command changes, for commands that only name it. */
  static #subjectOf(
    command: Exclude<Command, { type: "put" | "update" }>,
  ): readonly [EntityKind, string] {
    switch (command.type) {
      case "react":
        return ["comment", command.commentId];
      case "complete":
      case "skip":
      case "completeForever":
      case "uncomplete":
        return ["task", command.taskId];
      case "delete":
      case "restore":
      case "purge":
        return [command.kind, command.entityId];
    }
  }

  /** What a command is about, so that the user can write it again. */
  static #textOf(state: WorkspaceState, command: Command): string {
    if (command.type === "put") {
      return LostChanges.#wordsIn(command.target.value);
    }
    const written =
      command.type === "update"
        ? LostChanges.#wordsIn(command.target.changes)
        : "";
    const [kind, id] =
      command.type === "update"
        ? ([command.target.kind, command.target.id] as const)
        : LostChanges.#subjectOf(command);
    return written === ""
      ? LostChanges.#wordsIn(state[kind].get(id) ?? {})
      : written;
  }
}
