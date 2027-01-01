/** @file Applying what the user does, and taking it back, with a word about it. */

import type { Command, WorkspaceState } from "@waymark/sync";

import type { SyncEngine } from "../sync/index.ts";
import type { RunOptions } from "./Controller.tsx";
import type { Offer } from "./Overlays.tsx";
import type { Toasts } from "./Toasts.tsx";

/** What the runner needs. */
interface CommandRunnerDependencies {
  readonly engine: SyncEngine;
  readonly toasts: Pick<Toasts, "notify" | "withdrawOffer">;
  /** Keep what commands completed for a moment, given the state before and after them. */
  readonly leave: (
    commands: readonly Command[],
    before: WorkspaceState,
    after: WorkspaceState,
  ) => void;
  /** Let what was completed go at once. */
  readonly stopLeaving: () => void;
}

/** Runs commands and undoes them, and says so. */
export class CommandRunner {
  readonly #dependencies: CommandRunnerDependencies;

  constructor(dependencies: CommandRunnerDependencies) {
    this.#dependencies = dependencies;
  }

  /** Apply commands; a label makes the action undoable and shows it in a toast. Returns whether they could be. */
  run(
    commands: readonly Command[],
    label: string | null,
    options: RunOptions = {},
  ): boolean {
    // Nothing to do is not something to undo.
    if (commands.length === 0) {
      return true;
    }
    const { engine, toasts, leave } = this.#dependencies;
    const before = engine.state;
    const result = engine.dispatch(commands, label);
    if (!result.ok) {
      toasts.notify(result.error);
      return false;
    }
    leave(commands, before, engine.state);
    if (label !== null && options.silent !== true) {
      toasts.notify(label, "undo");
    } else {
      // Undo would now take back this instead of what the message says, and there is nothing to redo.
      toasts.withdrawOffer();
    }
    return true;
  }

  /** Take back the last action, or do again what was undone last; say what that was, and offer the other. */
  take(offer: Offer): void {
    const { engine, toasts, stopLeaving } = this.#dependencies;
    const isUndo = offer === "undo";
    const result = isUndo ? engine.undo() : engine.redo();
    stopLeaving();
    switch (result.kind) {
      case "nothing":
        toasts.notify(`Nothing to ${offer}.`);
        return;
      case "done":
        toasts.notify(
          `${isUndo ? "Undid" : "Redid"}: ${result.label}`,
          isUndo ? "redo" : "undo",
        );
        return;
      case "failed":
        toasts.notify(`Couldn't ${offer} "${result.label}": ${result.reason}`);
    }
  }
}
