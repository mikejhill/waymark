/** @file Teams: the ones the user is in, and what each holds. */

import {
  compareKeys,
  type Folder,
  type Label,
  type Project,
  type SavedView,
  type Team,
} from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { live } from "./entities.js";

/** A folder with its projects. */
export interface Shelf {
  readonly folder: Folder;
  readonly projects: readonly Project[];
}

/** Everything in a team, in order. */
export interface TeamContents {
  /** Projects outside every folder. */
  readonly loose: readonly Project[];
  readonly shelves: readonly Shelf[];
  readonly labels: readonly Label[];
  readonly views: readonly SavedView[];
}

/** Sort by manual order. */
function inOrder<T extends { readonly order: string }>(
  items: readonly T[],
): T[] {
  return [...items].sort((a, b) => compareKeys(a.order, b.order));
}

/** The user's teams, in their own order. */
export function teamsOf(state: WorkspaceState): Team[] {
  return inOrder(live(state.team));
}

/** The folder a project is shown in, or null when it has none or its folder is in the trash. */
export function folderOf(
  state: WorkspaceState,
  project: Project,
): Folder | null {
  const folder = state.folder.get(project.folderId ?? "");
  return folder?.deletedAt === null ? folder : null;
}

/** What a team holds, leaving out archived projects. */
export function contentsOfTeam(
  state: WorkspaceState,
  teamId: string,
): TeamContents {
  const inTeam = (entity: {
    readonly teamId?: string | null | undefined;
  }): boolean => entity.teamId === teamId;
  const projects = inOrder(
    live(state.project).filter((p) => inTeam(p) && p.archivedAt === null),
  );
  return {
    loose: projects.filter((project) => folderOf(state, project) === null),
    shelves: inOrder(live(state.folder).filter(inTeam)).map((folder) => ({
      folder,
      projects: projects.filter(
        (project) => folderOf(state, project)?.id === folder.id,
      ),
    })),
    labels: inOrder(live(state.label).filter(inTeam)),
    views: inOrder(live(state.view).filter(inTeam)),
  };
}

/** A team's unarchived projects in the order the legend shows them. */
export function projectsOfTeam(
  state: WorkspaceState,
  teamId: string,
): Project[] {
  const { loose, shelves } = contentsOfTeam(state, teamId);
  return [...loose, ...shelves.flatMap(({ projects }) => projects)];
}
