/** @file Batches of commands from a device. */

import { Commands, type Command } from "@waymark/sync";

import { HttpError } from "../shared/errors.ts";
import type { CommandResult, WorkspaceService } from "../workspace/index.ts";

/** A command as it was sent: decoded, or why it cannot be. */
export type Sent =
  | { readonly id: string; readonly command: Command }
  | { readonly id: string; readonly command: null; readonly error: string };

/** Reads and applies batches of commands. */
export class CommandBatches {
  static readonly #maxBatch = 500;

  /** Apply a batch, rejecting the invalid commands without holding up the rest. */
  static applyAll(
    workspace: WorkspaceService,
    userId: string,
    batch: readonly Sent[],
  ): CommandResult[] {
    const applied = workspace.apply(
      userId,
      batch.flatMap(({ command }) => command ?? []),
    );
    return batch.flatMap((sent) =>
      sent.command === null
        ? [{ id: sent.id, status: "rejected" as const, error: sent.error }]
        : applied.splice(0, 1),
    );
  }

  /** Decode a command batch. */
  static read(body: unknown): Sent[] {
    if (
      typeof body !== "object" ||
      body === null ||
      !("commands" in body) ||
      !Array.isArray(body.commands)
    ) {
      throw new HttpError(400, "badRequest", "Send { commands: [...] }");
    }
    const raw: unknown[] = body.commands;
    if (raw.length > CommandBatches.#maxBatch) {
      throw new HttpError(
        400,
        "badRequest",
        `Send at most ${String(CommandBatches.#maxBatch)} commands at once`,
      );
    }
    return raw.map((item, index) => CommandBatches.#readOne(item, index));
  }

  /** Decode one command. Only one without an id fails the batch: the others can be told apart. */
  static #readOne(item: unknown, index: number): Sent {
    const decoded = Commands.decode(item);
    if (decoded.ok) {
      return { id: decoded.command.id, command: decoded.command };
    }
    if (
      typeof item === "object" &&
      item !== null &&
      "id" in item &&
      typeof item.id === "string"
    ) {
      return { id: item.id, command: null, error: decoded.error };
    }
    throw new HttpError(
      400,
      "badRequest",
      `Command ${String(index)} is invalid: ${decoded.error}`,
    );
  }
}
