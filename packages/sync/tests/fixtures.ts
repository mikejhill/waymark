/** @file Builders for sync tests: entities with defaults and a seeded workspace. */

import type { Label, Project, Section, Task, Team } from "@waymark/core";

import {
  CommandRunner,
  WorkspaceStates,
  type Command,
  type WorkspaceState,
} from "../src/index.ts";

export const T0 = "2026-12-17T09:00:00.000Z";
export const T1 = "2026-12-17T10:00:00.000Z";
export const T2 = "2026-12-17T11:00:00.000Z";

/** Makes entities with a default for every field, and workspaces that hold them. */
export class Sample {
  static #counter = 0;

  /** A unique command id. */
  static nextId(): string {
    Sample.#counter++;
    return `c${String(Sample.#counter)}`;
  }

  /** A project with defaults. */
  static project(overrides: Partial<Project> = {}): Project {
    return {
      id: "p1",
      name: "Home",
      description: "",
      color: "teal",
      parentId: null,
      order: "V",
      isInbox: false,
      favorite: false,
      archivedAt: null,
      collapsed: false,
      createdAt: T0,
      updatedAt: T0,
      deletedAt: null,
      ...overrides,
    };
  }

  /** A team with defaults. */
  static team(overrides: Partial<Team> = {}): Team {
    return {
      id: "team1",
      name: "Crew",
      color: "slate",
      order: "V",
      collapsed: false,
      createdAt: T0,
      updatedAt: T0,
      deletedAt: null,
      ...overrides,
    };
  }

  /** A section with defaults. */
  static section(overrides: Partial<Section> = {}): Section {
    return {
      id: "s1",
      projectId: "p1",
      name: "Errands",
      order: "V",
      archivedAt: null,
      collapsed: false,
      createdAt: T0,
      updatedAt: T0,
      deletedAt: null,
      ...overrides,
    };
  }

  /** A label with defaults. */
  static label(overrides: Partial<Label> = {}): Label {
    return {
      id: "l1",
      name: "bills",
      color: "red",
      order: "V",
      favorite: false,
      createdAt: T0,
      updatedAt: T0,
      deletedAt: null,
      ...overrides,
    };
  }

  /** A task with defaults. */
  static task(overrides: Partial<Task> = {}): Task {
    return {
      id: "t1",
      title: "Task",
      description: "",
      projectId: "inbox",
      sectionId: null,
      parentId: null,
      order: "V",
      priority: 4,
      labels: [],
      due: null,
      deadline: null,
      durationMinutes: null,
      uncompletable: false,
      completedAt: null,
      completionCount: 0,
      collapsed: false,
      createdAt: T0,
      updatedAt: T0,
      deletedAt: null,
      ...overrides,
    };
  }

  /** Apply commands in order, failing the test on the first rejection. */
  static applyAll(
    state: WorkspaceState,
    commands: readonly Command[],
  ): WorkspaceState {
    return commands.reduce(
      (current, command) => CommandRunner.applyTo(current, command).state,
      state,
    );
  }

  /** A put command for any entity. */
  static put(target: Extract<Command, { type: "put" }>["target"]): Command {
    return { id: Sample.nextId(), type: "put", target };
  }

  /** A workspace with an Inbox, a Home project with one section, and no tasks. */
  static seeded(): WorkspaceState {
    return Sample.applyAll(WorkspaceStates.empty(), [
      Sample.put({
        kind: "project",
        value: Sample.project({ id: "inbox", name: "Inbox", isInbox: true }),
      }),
      Sample.put({ kind: "project", value: Sample.project() }),
      Sample.put({ kind: "section", value: Sample.section() }),
    ]);
  }
}
