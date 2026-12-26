/** @file Builders for tests with several people: entities, and three accounts on one server. */

import type { Comment, Project, Role, Section, Task } from "@waymark/core";
import type { Command, WorkspaceState } from "@waymark/sync";

import { Harness, Ids } from "./harness.ts";

/** Three people on one server. */
export class Group {
  readonly h: Harness = Harness.open();

  constructor() {
    for (const [index, id] of ["ana", "bo", "cy"].entries()) {
      this.h.store.users.insert({
        id,
        name: id,
        passwordHash: "x",
        createdAt: Made.at,
        rev: 0,
        owner: index === 0,
      });
      this.h.workspace.initialize(id);
    }
    this.put("ana", { kind: "project", value: Made.project("team") });
    this.put("ana", { kind: "section", value: Made.section("s1", "team") });
    this.put("ana", {
      kind: "task",
      value: Made.task("t1", "team", { sectionId: "s1" }),
    });
    this.put("ana", { kind: "comment", value: Made.comment("c1", "t1") });
  }

  /** Apply a command as someone; returns the reason it was rejected, or null. */
  run(userId: string, command: Command): string | null {
    return this.h.workspace.apply(userId, [command])[0]?.error ?? null;
  }

  /** Store an entity as someone. */
  put(
    userId: string,
    target: Extract<Command, { type: "put" }>["target"],
  ): string | null {
    return this.run(userId, { id: Ids.next(), type: "put", target });
  }

  /** Change a task as someone. */
  update(userId: string, id: string, changes: Partial<Task>): string | null {
    return this.run(userId, {
      id: Ids.next(),
      type: "update",
      at: Made.at,
      target: { kind: "task", id, changes },
    });
  }

  /** Delete or purge something as someone. */
  remove(
    userId: string,
    type: "delete" | "purge" | "restore",
    kind: "task" | "project" | "section",
    entityId: string,
  ): string | null {
    return this.run(
      userId,
      type === "purge"
        ? { id: Ids.next(), type, kind, entityId }
        : { id: Ids.next(), type, at: Made.at, kind, entityId },
    );
  }

  /** Share the team project. */
  share(userId: string, role: Role = "editor"): void {
    this.h.sharing.add("ana", "team", userId, role);
  }

  /** Someone's workspace. */
  state(userId: string): WorkspaceState {
    return this.h.workspace.state(userId);
  }
}

/** Makes what people share. */
export class Made {
  static readonly at = "2026-12-17T09:00:00.000Z";
  static readonly base = {
    createdAt: Made.at,
    updatedAt: Made.at,
    deletedAt: null,
  };
  static readonly dayMs = 24 * 60 * 60 * 1000;

  /** A project. */
  static project(id: string, changes: Partial<Project> = {}): Project {
    return {
      ...Made.base,
      id,
      name: id,
      description: "",
      color: "teal",
      parentId: null,
      order: "V",
      isInbox: false,
      favorite: false,
      archivedAt: null,
      collapsed: false,
      ...changes,
    };
  }

  /** A section. */
  static section(id: string, projectId: string): Section {
    return {
      ...Made.base,
      id,
      projectId,
      name: id,
      order: "V",
      archivedAt: null,
      collapsed: false,
    };
  }

  /** A task. */
  static task(
    id: string,
    projectId: string,
    changes: Partial<Task> = {},
  ): Task {
    return {
      ...Made.base,
      id,
      title: id,
      description: "",
      projectId,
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
      ...changes,
    };
  }

  /** A comment on a task. */
  static comment(id: string, taskId: string): Comment {
    return {
      ...Made.base,
      id,
      taskId,
      projectId: null,
      body: id,
      attachments: [],
    };
  }

  /** What everyone should agree on about the team project. */
  static sharedPart(state: WorkspaceState): string {
    const own = state.project.get("team");
    const tasks = [...state.task.values()].filter(
      (t) => t.projectId === "team",
    );
    const ids = new Set(tasks.map(({ id }) => id));
    const byId = (a: { id: string }, b: { id: string }): number =>
      a.id < b.id ? -1 : 1;
    return JSON.stringify([
      [own?.name, own?.color, own?.deletedAt, own?.archivedAt],
      [...state.section.values()]
        .filter((s) => s.projectId === "team")
        .sort(byId)
        .map(({ id, name, deletedAt }) => [id, name, deletedAt]),
      tasks
        .sort(byId)
        .map((t) => [
          t.id,
          t.title,
          t.sectionId,
          t.assigneeId ?? null,
          t.completedAt,
          t.deletedAt,
        ]),
      [...state.comment.values()]
        .filter((c) => ids.has(c.taskId ?? ""))
        .sort(byId)
        .map(({ id, body, reactions, deletedAt }) => [
          id,
          body,
          reactions,
          deletedAt,
        ]),
      [...state.member.values()]
        .sort(byId)
        .map(({ userId, role }) => [userId, role]),
    ]);
  }
}
