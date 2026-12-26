/** @file Projects, as the API offers them. */

import { EntityActions, Lookup, ProjectActions } from "@waymark/sync";
import type { z } from "zod";

import type { WorkspaceService } from "../workspace/index.ts";
import type { Edits } from "./edits.ts";
import { Finder } from "./finder.ts";
import { Pages } from "./pages.ts";
import { ApiViews, type ApiSchemas, type Page } from "./schemas.ts";
import { TaskInput } from "./task-input.ts";

/** Lists, adds, and changes projects. */
export class ProjectApi {
  readonly #workspace: WorkspaceService;
  readonly #edits: Edits;

  constructor(workspace: WorkspaceService, edits: Edits) {
    this.#workspace = workspace;
    this.#edits = edits;
  }

  /** Every project, archived ones included. */
  list(
    userId: string,
    filter: z.output<typeof ApiSchemas.pageFilter>,
  ): Page<object> {
    const state = this.#workspace.state(userId);
    return Pages.of(Lookup.live(state.project), filter, (project) =>
      ApiViews.project(project),
    );
  }

  /** One project. */
  get(userId: string, id: string): object {
    return ApiViews.project(
      new Finder(this.#workspace.state(userId)).find("project", id),
    );
  }

  /** Add a project. */
  add(userId: string, input: z.output<typeof ApiSchemas.newProject>): object {
    const { name, parentId, teamId, description, color } = input;
    const project = this.#edits.create(userId, "project", (context) => {
      const parent =
        parentId === undefined
          ? undefined
          : new Finder(context.state).find("project", parentId);
      const team = teamId ?? parent?.teamId ?? null;
      const changes = TaskInput.sent({ description, color });
      return new ProjectActions(context)
        .add(name, parent?.id ?? null, team)
        .map((command) =>
          command.type === "put" && command.target.kind === "project"
            ? {
                ...command,
                target: {
                  ...command.target,
                  value: { ...command.target.value, ...changes },
                },
              }
            : command,
        );
    });
    return ApiViews.project(project);
  }

  /** Change some fields of a project. */
  edit(
    userId: string,
    id: string,
    input: z.output<typeof ApiSchemas.projectChanges>,
  ): object {
    const state = this.#edits.act(userId, (context) => {
      new Finder(context.state).find("project", id);
      const { archived, ...fields } = input;
      const changes = TaskInput.sent({
        ...fields,
        archivedAt:
          archived === undefined
            ? undefined
            : archived
              ? context.now.toISOString()
              : null,
      });
      return [
        new EntityActions(context).update({ kind: "project", id, changes }),
      ];
    });
    return ApiViews.project(new Finder(state).find("project", id));
  }
}
