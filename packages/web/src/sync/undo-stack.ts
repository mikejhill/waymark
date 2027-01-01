/** @file What can be taken back, or done again. */

import {
  CommandError,
  Undoing,
  type Command,
  type Done,
  type WorkspaceState,
} from "@waymark/sync";

import type { DispatchResult } from "./authoring.ts";

/** What became of an undo or a redo. */
export type UndoResult =
  | { readonly kind: "nothing" }
  | { readonly kind: "done"; readonly label: string }
  | {
      readonly kind: "failed";
      readonly label: string;
      readonly reason: string;
    };

/** One action, or the undoing of one, which redoing takes back. */
interface UndoEntry {
  readonly label: string;
  readonly done: Done;
}

/** Remembers the most recent actions, and takes them back. */
export class UndoStack {
  static readonly #most = 50;

  #entries: readonly UndoEntry[] = [];

  /** What `takeBack` would take back, or null. */
  get label(): string | null {
    return this.#entries.at(-1)?.label ?? null;
  }

  /** Remember an action. */
  push(label: string, done: Done): void {
    this.#entries = [...this.#entries, { label, done }].slice(-UndoStack.#most);
  }

  /** Forget every action. */
  clear(): void {
    this.#entries = [];
  }

  /**
   * Take back the most recent action, except for what changed again since, by dispatching
   * commands made now for the workspace as it is.
   */
  takeBack(
    view: WorkspaceState,
    made: { readonly now: Date; readonly newId: () => string },
    dispatch: (commands: readonly Command[], label: string) => DispatchResult,
  ): UndoResult {
    const entry = this.#entries.at(-1);
    if (entry === undefined) {
      return { kind: "nothing" };
    }
    this.#entries = this.#entries.slice(0, -1);
    const { label } = entry;
    try {
      const commands = Undoing.commandsFor(view, entry.done, made);
      if (commands.length === 0) {
        return { kind: "failed", label, reason: "it has changed since" };
      }
      const result = dispatch(commands, label);
      return result.ok
        ? { kind: "done", label }
        : { kind: "failed", label, reason: result.error };
    } catch (error: unknown) {
      if (error instanceof CommandError) {
        return { kind: "failed", label, reason: error.message };
      }
      throw error;
    }
  }
}
