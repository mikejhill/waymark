/** @file Build workspace states by running the same actions the UI runs. */

import { parseTaskLine, type Task } from "@waymark/core";
import {
  applyCommand,
  emptyState,
  withChange,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import {
  lineContextFor,
  type ActionContext,
  type AddDefaults,
} from "../src/workspace/index.js";
import { idSource, INBOX, NOW } from "./fakes.js";

export const NO_DEFAULTS: AddDefaults = {
  projectId: null,
  sectionId: null,
  due: null,
  labels: [],
};

/** A small mutable workspace for tests. */
export class Workspace {
  state: WorkspaceState = withChange(emptyState(), {
    kind: "project",
    id: INBOX.id,
    entity: INBOX,
  });
  readonly now: Date;
  readonly #ids = idSource("e");

  constructor(now: Date = NOW) {
    this.now = now;
  }

  /** A context for building commands. */
  context(): ActionContext {
    return { state: this.state, now: this.now, newId: this.#ids };
  }

  /** Apply commands, returning them. */
  run(commands: readonly Command[]): readonly Command[] {
    for (const command of commands) {
      this.state = applyCommand(this.state, command).state;
    }
    return commands;
  }

  /** Parse a task line against the current state. */
  draft(line: string): ReturnType<typeof parseTaskLine> {
    return parseTaskLine(line, lineContextFor(this.state, this.now));
  }

  /** The live task with a title. */
  task(title: string): Task {
    const found = [...this.state.task.values()].find(
      (task) => task.title === title,
    );
    if (found === undefined) {
      throw new Error(`No task titled ${title}`);
    }
    return found;
  }

  /** A project id by name. */
  projectId(name: string): string {
    return (
      [...this.state.project.values()].find((project) => project.name === name)
        ?.id ?? ""
    );
  }
}
