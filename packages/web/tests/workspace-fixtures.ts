/** @file Build workspace states by running the same actions the UI runs. */

import { TaskLineParser, type Member, type Task } from "@waymark/core";
import {
  CommandRunner,
  WorkspaceStates,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import {
  ProjectActions,
  TaskLineActions,
  ReadingContexts,
  SettingActions,
  type ActionContext,
  type AddDefaults,
} from "../src/workspace/index.ts";
import { TestIds, INBOX, NOW } from "./fakes.ts";

/** A small mutable workspace for tests. */
export class Workspace {
  state: WorkspaceState = WorkspaceStates.withChange(WorkspaceStates.empty(), {
    kind: "project",
    id: INBOX.id,
    entity: INBOX,
  });
  readonly now: Date;
  readonly #ids = TestIds.from("e");

  constructor(now: Date = NOW) {
    this.now = now;
    // Tests read the same wherever they run.
    this.run(
      new SettingActions(this.context()).set("dateFormat", "month-first"),
    );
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
      [...this.state.project.values()].find((project) => project.name === name)
        ?.id ?? ""
    );
  }
}

/** Makes workspaces that several tests need. */
export class Workspaces {
  static readonly noDefaults: AddDefaults = {
    projectId: null,
    sectionId: null,
    due: null,
    labels: [],
  };

  /** A workspace with a project shared between its user, Ana, and Sam. */
  static team(): Workspace {
    const ws = new Workspace();
    ws.state = { ...ws.state, userId: "ana" };
    ws.run(new ProjectActions(ws.context()).add("Trip", null));
    for (const [userId, name] of [
      ["ana", "Ana"],
      ["sam", "Sam"],
    ] as const) {
      const entity: Member = {
        id: `m-${userId}`,
        projectId: ws.projectId("Trip"),
        userId,
        name,
        role: userId === "ana" ? "owner" : "editor",
        createdAt: ws.now.toISOString(),
        updatedAt: ws.now.toISOString(),
        deletedAt: null,
      };
      ws.state = WorkspaceStates.withChange(ws.state, {
        kind: "member",
        id: entity.id,
        entity,
      });
    }
    for (const line of [
      "Pack today +Sam #Trip",
      "Book today +me #Trip",
      "Plan today #Trip",
    ]) {
      ws.run(
        new TaskLineActions(ws.context()).add(
          ws.draft(line),
          Workspaces.noDefaults,
        ),
      );
    }
    return ws;
  }
}
