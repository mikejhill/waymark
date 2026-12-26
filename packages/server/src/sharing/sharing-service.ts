/** @file Sharing projects and teams: adding people, changing their roles, and leaving. */

import { randomUUID } from "node:crypto";

import type { Member, Project, Role } from "@waymark/core";
import { Access, type Change, type WorkspaceState } from "@waymark/sync";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { SqliteStore } from "../store/index.ts";
import {
  attach,
  detach,
  type ActivityDraft,
  type News,
  type WorkspaceService,
} from "../workspace/index.ts";

/** Roles that can be given; a project has one owner. */
const GIVEN: ReadonlySet<string> = new Set(["editor", "commenter", "viewer"]);

/** Read a role that can be given. */
function givenRole(role: string): Role {
  if (!GIVEN.has(role)) {
    throw new HttpError(
      400,
      "badRequest",
      "Choose editor, commenter, or viewer",
    );
  }
  return role as Role;
}

/** A change that stores a member. */
function put(member: Member): Change {
  return { kind: "member", id: member.id, entity: member };
}

/** A change that removes a member. */
function drop(member: Member): Change {
  return { kind: "member", id: member.id, entity: null };
}

/** What a notification says was shared. */
function named(
  state: WorkspaceState,
  id: string,
): Omit<News, "event" | "taskId" | "text"> {
  const team = state.team.get(id);
  return team === undefined
    ? { projectId: id, title: state.project.get(id)?.name ?? "" }
    : { projectId: null, teamId: id, title: team.name };
}

/** A history entry for someone joining or leaving; no name when they did it themselves. */
function membership(
  event: "joined" | "left",
  state: WorkspaceState,
  projectId: string,
  person: { readonly id: string; readonly name: string },
): ActivityDraft {
  return {
    event,
    kind: "member",
    entityId: person.id,
    projectId,
    taskId: null,
    title: named(state, projectId).title,
    detail: person.name,
  };
}

/** Refuse projects that cannot have members of their own. */
function checkShareable(project: Project | undefined): void {
  if (project?.isInbox === true) {
    throw new HttpError(400, "badRequest", "The Inbox cannot be shared");
  }
  if ((project?.teamId ?? null) !== null) {
    throw new HttpError(
      400,
      "badRequest",
      "Everyone in the team has this project; add people to the team instead",
    );
  }
}

/** Manages who shares each project and team. A `projectId` here names either. */
export class SharingService {
  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #clock: Clock;

  constructor(store: SqliteStore, workspace: WorkspaceService, clock: Clock) {
    this.#store = store;
    this.#workspace = workspace;
    this.#clock = clock;
  }

  /**
   * Share a project with someone, who sees it at their next sync.
   * @throws HttpError when the user does not own the project, or the person cannot be added.
   */
  add(
    actorId: string,
    projectId: string,
    userId: string,
    roleName: string,
  ): void {
    const role = givenRole(roleName);
    this.#workspace.atomically(() => {
      const state = this.#owned(actorId, projectId);
      const person = this.#store.findUser({ id: userId });
      if (person === null) {
        throw new HttpError(404, "notFound", "No such person");
      }
      const current = new Access(state).membersOf(projectId);
      if (
        userId === actorId ||
        current.some((member) => member.userId === userId)
      ) {
        throw new HttpError(
          409,
          "conflict",
          `${person.name} already has this project`,
        );
      }
      const added = [
        ...(current.length === 0
          ? [this.#member(projectId, actorId, "owner")]
          : []),
        this.#member(projectId, userId, role),
      ];
      for (const id of [actorId, ...this.#others(current, actorId)]) {
        this.#workspace.write(id, added.map(put));
      }
      this.#workspace.write(userId, [
        ...attach(this.#workspace.state(userId), state, projectId),
        ...[...current, ...added].map(put),
      ]);
      this.#workspace.tell(userId, actorId, [
        {
          event: "shared",
          taskId: null,
          text: "",
          ...named(state, projectId),
        },
      ]);
      this.#workspace.record(actorId, [
        membership("joined", state, projectId, person),
      ]);
    });
  }

  /**
   * Change someone's role.
   * @throws HttpError when the user does not own the project, or the person is not an ordinary member.
   */
  setRole(
    actorId: string,
    projectId: string,
    userId: string,
    roleName: string,
  ): void {
    const role = givenRole(roleName);
    this.#workspace.atomically(() => {
      const members = new Access(this.#owned(actorId, projectId)).membersOf(
        projectId,
      );
      const member = this.#ordinary(members, userId);
      this.#writeAll(members, [
        put({ ...member, role, updatedAt: this.#now() }),
      ]);
    });
  }

  /**
   * Take a project away from someone, or leave it yourself.
   * @throws HttpError when a person other than the owner names someone else, or the owner names themselves.
   */
  remove(actorId: string, projectId: string, userId: string): void {
    this.#workspace.atomically(() => {
      const state =
        actorId === userId
          ? this.#workspace.state(actorId)
          : this.#owned(actorId, projectId);
      // Leaving one project of a team would leave the team half left.
      checkShareable(state.project.get(projectId));
      const members = new Access(state).membersOf(projectId);
      const { name } = this.#ordinary(members, userId);
      this.#leave(members, projectId, userId);
      this.#workspace.record(actorId, [
        membership("left", state, projectId, {
          id: userId,
          name: actorId === userId ? "" : name,
        }),
      ]);
    });
  }

  /** Take someone out of every shared project; one they own passes to another member. */
  removeUser(userId: string): void {
    this.#workspace.atomically(() => {
      const state = this.#workspace.state(userId);
      const projects = new Set(
        [...state.member.values()].map(({ projectId }) => projectId),
      );
      for (const projectId of projects) {
        const members = new Access(state).membersOf(projectId);
        const others = members.filter((member) => member.userId !== userId);
        // Members come sorted by role, so the next one is the most trusted.
        const [heir] = others;
        if (
          heir !== undefined &&
          new Access(state).roleOf(projectId, userId) === "owner"
        ) {
          this.#writeAll(others, [
            put({ ...heir, role: "owner", updatedAt: this.#now() }),
          ]);
        }
        this.#leave(members, projectId, userId);
        this.#workspace.record(userId, [
          membership("left", state, projectId, { id: userId, name: "" }),
        ]);
      }
    });
  }

  /** Changes that clear tasks given to people who no longer have the project. */
  #unassign(
    state: WorkspaceState,
    projectId: string,
    gone: ReadonlySet<string>,
  ): Change[] {
    const updatedAt = this.#now();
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
  #leave(members: readonly Member[], projectId: string, userId: string): void {
    this.#workspace.write(
      userId,
      detach(this.#workspace.state(userId), projectId),
    );
    const rest = members.filter((member) => member.userId !== userId);
    const gone = members.filter(
      (member) => member.userId === userId || rest.length === 1,
    );
    const ids = new Set(gone.map((member) => member.userId));
    for (const { userId: other } of rest) {
      this.#workspace.write(other, [
        ...gone.map(drop),
        ...this.#unassign(this.#workspace.state(other), projectId, ids),
      ]);
    }
  }

  /** The owner's workspace, checking that the user may manage the project or team. */
  #owned(actorId: string, id: string): WorkspaceState {
    const state = this.#workspace.state(actorId);
    const project = state.project.get(id);
    if ((project ?? state.team.get(id))?.deletedAt !== null) {
      throw new HttpError(404, "notFound", "No such project or team");
    }
    checkShareable(project);
    if ((new Access(state).roleOf(id, actorId) ?? "owner") !== "owner") {
      throw new HttpError(403, "forbidden", "Only the owner can share this");
    }
    return state;
  }

  /** A member who is not the owner. */
  #ordinary(members: readonly Member[], userId: string): Member {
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
  #member(projectId: string, userId: string, role: Role): Member {
    const at = this.#now();
    return {
      id: randomUUID(),
      projectId,
      userId,
      name: this.#store.findUser({ id: userId })?.name ?? "",
      role,
      createdAt: at,
      updatedAt: at,
      deletedAt: null,
    };
  }

  /** Everyone's id but one. */
  #others(members: readonly Member[], userId: string): string[] {
    return members.map((member) => member.userId).filter((id) => id !== userId);
  }

  /** Write the same changes to each member's workspace. */
  #writeAll(members: readonly Member[], changes: readonly Change[]): void {
    for (const { userId } of members) {
      this.#workspace.write(userId, changes);
    }
  }

  /** The current time as text. */
  #now(): string {
    return this.#clock.now().toISOString();
  }
}
