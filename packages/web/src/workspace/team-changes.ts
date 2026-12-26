/** @file Where a project can go, and the commands that make and arrange teams. */

import type { Folder, Project, Team } from "@waymark/core";
import {
  Access,
  EntityActions,
  Lookup,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import { People } from "./people.ts";
import { Teams } from "./teams.ts";

/** A place a project can go: no team, a team, or a folder in one. */
export interface ProjectPlace {
  /** Names the place in a select: empty, `team`, or `team/folder`. */
  readonly key: string;
  readonly label: string;
  readonly teamId: string | null;
  readonly folderId: string | null;
}

/** Where projects are, and could be. */
export class ProjectPlaces {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The place a project is in. */
  of(project: Project): string {
    const teamId = project.teamId ?? null;
    const folder = new Teams(this.#state).folderOf(project);
    return teamId === null
      ? ""
      : folder === null
        ? teamId
        : `${teamId}/${folder.id}`;
  }

  /** The places the user may move a project to, with the one it is in. */
  choicesFor(project: Project): ProjectPlace[] {
    const current = project.teamId ?? null;
    // A project shared by itself has its own members, and only a team's owner may take one out.
    const stuck =
      current === null
        ? new Access(this.#state).membersOf(project.id).length > 0
        : !new People(this.#state).isOwner(current);
    const teams = new Teams(this.#state)
      .all()
      .filter(
        ({ id }) =>
          new People(this.#state).mayEdit(id) && (id === current || !stuck),
      );
    const personal: ProjectPlace = {
      key: "",
      label: "No Team",
      teamId: null,
      folderId: null,
    };
    return [
      ...(current === null || !stuck ? [personal] : []),
      ...teams.flatMap((team) => [
        { key: team.id, label: team.name, teamId: team.id, folderId: null },
        ...new Teams(this.#state)
          .contentsOf(team.id)
          .shelves.map(({ folder }) => ({
            key: `${team.id}/${folder.id}`,
            label: `${team.name} / ${folder.name}`,
            teamId: team.id,
            folderId: folder.id,
          })),
      ]),
    ];
  }
}

/** Changes teams, and what is in them. */
export class TeamActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands creating a team. */
  addTeam(name: string): Command[] {
    const value: Team = {
      ...new EntityActions(this.#context).base(),
      name,
      color: "slate",
      order: Lookup.keyAfterLast(Lookup.live(this.#context.state.team)),
      collapsed: false,
    };
    return [
      {
        id: this.#context.newId(),
        type: "put",
        target: { kind: "team", value },
      },
    ];
  }

  /** Commands creating a folder at the end of a team's folders. */
  addFolder(teamId: string, name: string): Command[] {
    const siblings = Lookup.live(this.#context.state.folder).filter(
      (folder) => folder.teamId === teamId,
    );
    const value: Folder = {
      ...new EntityActions(this.#context).base(),
      teamId,
      name,
      order: Lookup.keyAfterLast(siblings),
      collapsed: false,
    };
    return [
      {
        id: this.#context.newId(),
        type: "put",
        target: { kind: "folder", value },
      },
    ];
  }

  /** Commands moving a project to a place, after what is there. Its sub-projects stay behind, one level up. */
  moveProject(
    project: Project,
    place: Pick<ProjectPlace, "teamId" | "folderId">,
  ): Command[] {
    const { state } = this.#context;
    const { teamId, folderId } = place;
    const siblings = [...state.project.values()].filter(
      (other) =>
        !other.isInbox &&
        other.id !== project.id &&
        (other.teamId ?? null) === teamId,
    );
    const children = [...state.project.values()].filter(
      (other) => other.parentId === project.id,
    );
    return [
      ...children.map((child) =>
        new EntityActions(this.#context).update({
          kind: "project",
          id: child.id,
          changes: { parentId: project.parentId },
        }),
      ),
      new EntityActions(this.#context).update({
        kind: "project",
        id: project.id,
        changes: {
          parentId: null,
          teamId,
          folderId,
          order: Lookup.keyAfterLast(siblings),
        },
      }),
    ];
  }

  /** Commands offering a label, saved view, or template to a team, or taking it back with null. */
  offerToTeam(
    kind: "label" | "view" | "template",
    id: string,
    teamId: string | null,
  ): Command[] {
    return [
      new EntityActions(this.#context).update({
        kind,
        id,
        changes: { teamId },
      }),
    ];
  }

  /** Commands folding or unfolding a team or folder in the sidebar, for the user alone. */
  toggleFold(kind: "team" | "folder", id: string): Command[] {
    const collapsed = this.#context.state[kind].get(id)?.collapsed !== true;
    return [
      new EntityActions(this.#context).update({
        kind,
        id,
        changes: { collapsed },
      }),
    ];
  }
}
