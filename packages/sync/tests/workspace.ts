/** @file Build workspace states by running actions. */

import { TaskLineParser, type Project, type Task } from "@waymark/core";

import {
  applyCommand,
  emptyState,
  lineContextFor,
  withChange,
  type ActionContext,
  type AddDefaults,
  type Command,
  type WorkspaceState,
} from "../src/index.ts";
import { project } from "./fixtures.ts";

/** Thursday morning on the device. */
const NOW = new Date(2026, 11, 17, 9, 0);

const INBOX: Project = project({ id: "inbox", name: "Inbox", isInbox: true });

/** Ids `e1`, `e2`, and so on. */
function idSource(prefix: string): () => string {
  let count = 0;
  return () => `${prefix}${String(++count)}`;
}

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
  draft(line: string): ReturnType<typeof TaskLineParser.parse> {
    return TaskLineParser.parse(line, lineContextFor(this.state, this.now));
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
