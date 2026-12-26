/** @file Who has a shared project or team, in everyone's copy of it. */

import { randomUUID } from "node:crypto";

import type { Member, Role } from "@waymark/core";
import { Access, type Change, type WorkspaceState } from "@waymark/sync";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { SqliteStore } from "../store/index.ts";
import { SharedCopies, type WorkspaceService } from "../workspace/index.ts";

/** What memberships work with. */
export interface MembershipsDependencies {
  readonly store: SqliteStore;
  readonly workspace: WorkspaceService;
  readonly clock: Clock;
}

/** Makes, changes, and removes members in the workspaces of all who share something. */
export class Memberships {
  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #clock: Clock;

  constructor({ store, workspace, clock }: MembershipsDependencies) {
    this.#store = store;
    this.#workspace = workspace;
    this.#clock = clock;
  }

  /** Changes that clear tasks given to people who no longer have the project. */
  #unassign(
    state: WorkspaceState,
    projectId: string,
    gone: ReadonlySet<string>,
  ): Change[] {
    const updatedAt = this.now();
    return [...state.task.values()]
      .filter(
        (task) =>
          new Access(state).spaceOf("task", task.id) === projectId &&
          gone.has(task.assigneeId ?? ""),
      )
      .map((task) => ({
        kind: "task",
        id: task.id,
        entity: { ...task, assigneeId: null, updatedAt },
      }));
  }

  /** Remove one member's copy and tell the rest; a project left with one person is no longer shared. */
  leave(members: readonly Member[], projectId: string, userId: string): void {
    this.#workspace.write(
      userId,
      new SharedCopies(this.#workspace.state(userId)).detach(projectId),
    );
    const rest = members.filter((member) => member.userId !== userId);
    const gone = members.filter(
      (member) => member.userId === userId || rest.length === 1,
    );
    const ids = new Set(gone.map((member) => member.userId));
    for (const { userId: other } of rest) {
      this.#workspace.write(other, [
        ...gone.map((member) => Memberships.drop(member)),
        ...this.#unassign(this.#workspace.state(other), projectId, ids),
      ]);
    }
  }

  /** A member who is not the owner. */
  static ordinary(members: readonly Member[], userId: string): Member {
    const member = members.find((candidate) => candidate.userId === userId);
    if (member === undefined) {
      throw new HttpError(404, "notFound", "That person is not a member");
    }
    if (member.role === "owner") {
      throw new HttpError(
        400,
        "badRequest",
        "The owner cannot leave or change role; delete it instead",
      );
    }
    return member;
  }

  /** Build a new member. */
  make(projectId: string, userId: string, role: Role): Member {
    const at = this.now();
    return {
      id: randomUUID(),
      projectId,
      userId,
      name: this.#store.users.find({ id: userId })?.name ?? "",
      role,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    };
  }

  /** Write the same changes to each member's workspace. */
  writeAll(members: readonly Member[], changes: readonly Change[]): void {
    for (const { userId } of members) {
      this.#workspace.write(userId, changes);
    }
  }

  /** The current time as text. */
  now(): string {
    return this.#clock.now().toISOString();
  }

  /** A change that stores a member. */
  static put(member: Member): Change {
    return { kind: "member", id: member.id, entity: member };
  }

  /** A change that removes a member. */
  static drop(member: Member): Change {
    return { kind: "member", id: member.id, entity: null };
  }
}
