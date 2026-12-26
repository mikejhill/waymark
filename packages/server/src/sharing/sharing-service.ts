/** @file Sharing projects and teams: adding people, changing their roles, and leaving. */

import type { Member } from "@waymark/core";
import { Access, type WorkspaceState } from "@waymark/sync";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { SqliteStore } from "../store/index.ts";
import { SharedCopies, type WorkspaceService } from "../workspace/index.ts";
import { Memberships } from "./memberships.ts";
import { SharingRules } from "./sharing-rules.ts";

/** What `SharingService` works with. */
export interface SharingServiceDependencies {
  readonly store: SqliteStore;
  readonly workspace: WorkspaceService;
  readonly clock: Clock;
}

/** Manages who shares each project and team. A `projectId` here names either. */
export class SharingService {
  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #members: Memberships;

  constructor({ store, workspace, clock }: SharingServiceDependencies) {
    this.#store = store;
    this.#workspace = workspace;
    this.#members = new Memberships({ store, workspace, clock });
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
    const role = SharingRules.givenRole(roleName);
    this.#workspace.transactions.run(() => {
      const state = this.#owned(actorId, projectId);
      const person = this.#store.users.find({ id: userId });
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
          ? [this.#members.make(projectId, actorId, "owner")]
          : []),
        this.#members.make(projectId, userId, role),
      ];
      for (const id of [actorId, ...SharingService.#others(current, actorId)]) {
        this.#workspace.write(
          id,
          added.map((member) => Memberships.put(member)),
        );
      }
      this.#workspace.write(userId, [
        ...new SharedCopies(this.#workspace.state(userId)).attach(
          state,
          projectId,
        ),
        ...[...current, ...added].map((member) => Memberships.put(member)),
      ]);
      this.#workspace.transactions.tell(userId, actorId, [
        {
          event: "shared",
          taskId: null,
          text: "",
          ...SharingRules.named(state, projectId),
        },
      ]);
      this.#workspace.transactions.record(actorId, [
        SharingRules.membership("joined", state, projectId, person),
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
    const role = SharingRules.givenRole(roleName);
    this.#workspace.transactions.run(() => {
      const members = new Access(this.#owned(actorId, projectId)).membersOf(
        projectId,
      );
      const member = Memberships.ordinary(members, userId);
      this.#members.writeAll(members, [
        Memberships.put({ ...member, role, updatedAt: this.#members.now() }),
      ]);
    });
  }

  /**
   * Take a project away from someone, or leave it yourself.
   * @throws HttpError when a person other than the owner names someone else, or the owner names themselves.
   */
  remove(actorId: string, projectId: string, userId: string): void {
    this.#workspace.transactions.run(() => {
      const state =
        actorId === userId
          ? this.#workspace.state(actorId)
          : this.#owned(actorId, projectId);
      // Leaving one project of a team would leave the team half left.
      SharingRules.checkShareable(state.project.get(projectId));
      const members = new Access(state).membersOf(projectId);
      const { name } = Memberships.ordinary(members, userId);
      this.#members.leave(members, projectId, userId);
      this.#workspace.transactions.record(actorId, [
        SharingRules.membership("left", state, projectId, {
          id: userId,
          name: actorId === userId ? "" : name,
        }),
      ]);
    });
  }

  /** Take someone out of every shared project; one they own passes to another member. */
  removeUser(userId: string): void {
    this.#workspace.transactions.run(() => {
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
          this.#members.writeAll(others, [
            Memberships.put({
              ...heir,
              role: "owner",
              updatedAt: this.#members.now(),
            }),
          ]);
        }
        this.#members.leave(members, projectId, userId);
        this.#workspace.transactions.record(userId, [
          SharingRules.membership("left", state, projectId, {
            id: userId,
            name: "",
          }),
        ]);
      }
    });
  }

  /** The owner's workspace, checking that the user may manage the project or team. */
  #owned(actorId: string, id: string): WorkspaceState {
    const state = this.#workspace.state(actorId);
    const project = state.project.get(id);
    if ((project ?? state.team.get(id))?.deletedAt !== null) {
      throw new HttpError(404, "notFound", "No such project or team");
    }
    SharingRules.checkShareable(project);
    if ((new Access(state).roleOf(id, actorId) ?? "owner") !== "owner") {
      throw new HttpError(403, "forbidden", "Only the owner can share this");
    }
    return state;
  }

  /** Everyone's id but one. */
  static #others(members: readonly Member[], userId: string): string[] {
    return members.map((member) => member.userId).filter((id) => id !== userId);
  }
}
