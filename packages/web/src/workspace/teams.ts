/** @file Teams: the ones the user is in, and what each holds. */

import type { Folder, Label, Project, SavedView, Team } from "@waymark/core";
import { Lookup, type WorkspaceState } from "@waymark/sync";

import { Ordering } from "./ordering.ts";

/** A folder with its projects. */
interface Shelf {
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

/** The teams someone is in, and what those hold. */
export class Teams {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** The user's teams, in their own order. */
  all(): Team[] {
    return Ordering.inOrder(Lookup.live(this.#state.team));
  }

  /** The folder a project is shown in, or null when it has none or its folder is in the trash. */
  folderOf(project: Project): Folder | null {
    const folder = this.#state.folder.get(project.folderId ?? "");
    return folder?.deletedAt === null ? folder : null;
  }

  /** What a team holds, leaving out archived projects. */
  contentsOf(teamId: string): TeamContents {
    const inTeam = (entity: {
      readonly teamId?: string | null | undefined;
    }): boolean => entity.teamId === teamId;
    const projects = Ordering.inOrder(
      Lookup.live(this.#state.project).filter(
        (p) => inTeam(p) && p.archivedAt === null,
      ),
    );
    return {
      loose: projects.filter((project) => this.folderOf(project) === null),
      shelves: Ordering.inOrder(
        Lookup.live(this.#state.folder).filter(inTeam),
      ).map((folder) => ({
        folder,
        projects: projects.filter(
          (project) => this.folderOf(project)?.id === folder.id,
        ),
      })),
      labels: Ordering.inOrder(Lookup.live(this.#state.label).filter(inTeam)),
      views: Ordering.inOrder(Lookup.live(this.#state.view).filter(inTeam)),
    };
  }

  /** A team's unarchived projects in the order the sidebar shows them. */
  projectsOf(teamId: string): Project[] {
    const { loose, shelves } = this.contentsOf(teamId);
    return [...loose, ...shelves.flatMap(({ projects }) => projects)];
  }
}
