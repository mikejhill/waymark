/** @file Changes that could not be kept, in words the user can act on. */

import type { Command, EntityKind, WorkspaceState } from "@waymark/sync";

/** A change that the server, or the state it is in now, does not allow. */
export interface LostChange {
  readonly id: string;
  /** Its words, or empty when it has none of its own. */
  readonly text: string;
  readonly reason: string;
}

/** The words in a command's fields, a line each, the title first. */
function wordsIn(fields: object): string {
  const known = new Map<string, unknown>(Object.entries(fields));
  return ["title", "name", "body", "description"]
    .map((name) => known.get(name))
    .filter((value) => typeof value === "string" && value !== "")
    .join("\n");
}

/** The kind and id of what a command changes, for commands that only name it. */
function subjectOf(
  command: Exclude<Command, { type: "put" | "update" }>,
): readonly [EntityKind, string] {
  switch (command.type) {
    case "react":
      return ["comment", command.commentId];
    case "complete":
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
function textOf(state: WorkspaceState, command: Command): string {
  if (command.type === "put") {
    return wordsIn(command.target.value);
  }
  const written =
    command.type === "update" ? wordsIn(command.target.changes) : "";
  const [kind, id] =
    command.type === "update"
      ? ([command.target.kind, command.target.id] as const)
      : subjectOf(command);
  return written === "" ? wordsIn(state[kind].get(id) ?? {}) : written;
}

/** Describe a saved command that this version cannot read, by whatever words it holds. */
export function unreadableChange(command: object, reason: string): LostChange {
  const { id, target } = command as { id?: unknown; target?: unknown };
  const { value, changes } = (target ?? {}) as {
    value?: object;
    changes?: object;
  };
  return { id: String(id), text: wordsIn(value ?? changes ?? {}), reason };
}

/** Describe a command that could not be kept. */
export function lostChange(
  state: WorkspaceState,
  command: Command,
  reason: string,
): LostChange {
  return { id: command.id, text: textOf(state, command), reason };
}
