/** @file Where a project can go, and the commands that make and arrange teams. */

import type { Folder, Project, Team } from "@waymark/core";
import {
  type ActionContext,
  EntityActions,
  type Command,
  Lookup,
  Access,
  type WorkspaceState,
} from "@waymark/sync";

import { isOwner, mayEdit } from "./people.ts";
import { contentsOfTeam, folderOf, teamsOf } from "./teams.ts";

/** A place a project can go: no team, a team, or a folder in one. */
export interface ProjectPlace {
  /** Names the place in a select: empty, `team`, or `team/folder`. */
  readonly key: string;
  readonly label: string;
  readonly teamId: string | null;
  readonly folderId: string | null;
}

/** The place a project is in. */
export function placeOf(state: WorkspaceState, project: Project): string {
  const teamId = project.teamId ?? null;
  const folder = folderOf(state, project);
  return teamId === null
    ? ""
    : folder === null
      ? teamId
      : `${teamId}/${folder.id}`;
}

/** The places the user may move a project to, with the one it is in. */
export function placesFor(
  state: WorkspaceState,
  project: Project,
): ProjectPlace[] {
  const current = project.teamId ?? null;
  // A project shared by itself has its own members, and only a team's owner may take one out.
  const stuck =
    current === null
      ? new Access(state).membersOf(project.id).length > 0
      : !isOwner(state, current);
  const teams = teamsOf(state).filter(
    ({ id }) => mayEdit(state, id) && (id === current || !stuck),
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
      ...contentsOfTeam(state, team.id).shelves.map(({ folder }) => ({
        key: `${team.id}/${folder.id}`,
        label: `${team.name} / ${folder.name}`,
        teamId: team.id,
        folderId: folder.id,
      })),
    ]),
  ];
}

/** Commands creating a team. */
export function addTeam(context: ActionContext, name: string): Command[] {
  const value: Team = {
    ...new EntityActions(context).base(),
    name,
    color: "slate",
    order: Lookup.keyAfterLast(Lookup.live(context.state.team)),
    collapsed: false,
  };
  return [
    { id: context.newId(), type: "put", target: { kind: "team", value } },
  ];
}

/** Commands creating a folder at the end of a team's folders. */
export function addFolder(
  context: ActionContext,
  teamId: string,
  name: string,
): Command[] {
  const siblings = Lookup.live(context.state.folder).filter(
    (folder) => folder.teamId === teamId,
  );
  const value: Folder = {
    ...new EntityActions(context).base(),
    teamId,
    name,
    order: Lookup.keyAfterLast(siblings),
    collapsed: false,
  };
  return [
    { id: context.newId(), type: "put", target: { kind: "folder", value } },
  ];
}

/** Commands moving a project to a place, after what is there. Its sub-projects stay behind, one level up. */
export function moveProject(
  context: ActionContext,
  project: Project,
  place: Pick<ProjectPlace, "teamId" | "folderId">,
): Command[] {
  const { state } = context;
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
      new EntityActions(context).update({
        kind: "project",
        id: child.id,
        changes: { parentId: project.parentId },
      }),
    ),
    new EntityActions(context).update({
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
export function offerToTeam(
  context: ActionContext,
  kind: "label" | "view" | "template",
  id: string,
  teamId: string | null,
): Command[] {
  return [new EntityActions(context).update({ kind, id, changes: { teamId } })];
}

/** Commands folding or unfolding a team or folder in the sidebar, for the user alone. */
export function toggleFold(
  context: ActionContext,
  kind: "team" | "folder",
  id: string,
): Command[] {
  const collapsed = context.state[kind].get(id)?.collapsed !== true;
  return [
    new EntityActions(context).update({ kind, id, changes: { collapsed } }),
  ];
}
