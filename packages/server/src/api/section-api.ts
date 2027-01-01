/** @file Sections, as the API offers them. */

import { EntityActions, Lookup, ProjectActions } from "@waymark/sync";
import type { z } from "zod";

import type { WorkspaceService } from "../workspace/index.ts";
import type { Edits } from "./edits.ts";
import { Finder } from "./finder.ts";
import { Pages } from "./pages.ts";
import type { ApiSchemas, Page } from "./schemas.ts";
import { ApiViews } from "./views.ts";

/** Lists, adds, and renames sections. */
export class SectionApi {
  readonly #workspace: WorkspaceService;
  readonly #edits: Edits;

  constructor(workspace: WorkspaceService, edits: Edits) {
    this.#workspace = workspace;
    this.#edits = edits;
  }

  /** Sections, of one project or all. */
  list(
    userId: string,
    filter: z.output<typeof ApiSchemas.sectionFilter>,
  ): Page<object> {
    const state = this.#workspace.state(userId);
    return Pages.of(
      Lookup.live(state.section).filter(
        ({ projectId }) =>
          filter.projectId === undefined || projectId === filter.projectId,
      ),
      filter,
      (section) => ApiViews.section(section),
    );
  }

  /** Add a section at the end of a project. */
  add(userId: string, projectId: string, name: string): object {
    const section = this.#edits.create(userId, "section", (context) => {
      new Finder(context.state).find("project", projectId);
      return new ProjectActions(context).addSection(projectId, name);
    });
    return ApiViews.section(section);
  }

  /** Rename a section. */
  rename(userId: string, id: string, name: string): object {
    const state = this.#edits.act(userId, (context) => {
      new Finder(context.state).find("section", id);
      return [
        new EntityActions(context).update({
          kind: "section",
          id,
          changes: { name },
        }),
      ];
    });
    return ApiViews.section(new Finder(state).find("section", id));
  }
}
