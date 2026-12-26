/** @file Build workspace states by running actions. */

import { TaskLineParser, type Project, type Task } from "@waymark/core";

import {
  CommandRunner,
  WorkspaceStates,
  ReadingContexts,
  type ActionContext,
  type AddDefaults,
  type Command,
  type WorkspaceState,
} from "../src/index.ts";
import { Sample } from "./fixtures.ts";

/** Thursday morning on the device. */
const NOW = new Date(2026, 11, 17, 9, 0);

const INBOX: Project = Sample.project({
  id: "inbox",
  name: "Inbox",
  isInbox: true,
});

/** Makes ids in order. */
class Ids {
  /** Ids `e1`, `e2`, and so on. */
  static counting(prefix: string): () => string {
    let count = 0;
    return () => `${prefix}${String(++count)}`;
  }
}

export const NO_DEFAULTS: AddDefaults = {
  projectId: null,
  sectionId: null,
  due: null,
  labels: [],
};

/** A small mutable workspace for tests. */
export class Workspace {
  state: WorkspaceState = WorkspaceStates.withChange(WorkspaceStates.empty(), {
    kind: "project",
    id: INBOX.id,
    entity: INBOX,
  });
  readonly now: Date;
  readonly #ids = Ids.counting("e");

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
      this.state = CommandRunner.applyTo(this.state, command).state;
    }
    return commands;
  }

  /** Parse a task line against the current state. */
  draft(line: string): ReturnType<typeof TaskLineParser.parse> {
    return TaskLineParser.parse(
      line,
      new ReadingContexts(this.state).forLine(this.now),
    );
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
      [...this.state.project.values()].find(({ name: known }) => known === name)
        ?.id ?? ""
    );
  }
}
