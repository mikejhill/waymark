/** @file Commands that change projects and their sections. */

import { type Project, type Section } from "@waymark/core";

import { type Command } from "../commands.ts";
import type { ActionContext } from "./action-context.ts";
import { Lookup } from "./entities.ts";
import { EntityActions } from "./entity-actions.ts";

/** Makes the commands that change projects and their sections. */
export class ProjectActions {
  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** Commands creating a project at the end of its siblings, or of a team's projects. */
  add(
    name: string,
    parentId: string | null,
    teamId: string | null = null,
  ): Command[] {
    const siblings = Lookup.live(this.#context.state.project).filter(
      (project) =>
        project.parentId === parentId &&
        (project.teamId ?? null) === teamId &&
        !project.isInbox,
    );
    const project: Project = {
      ...new EntityActions(this.#context).base(),
      name,
      description: "",
      color: "slate",
      parentId,
      order: Lookup.keyAfterLast(siblings),
      isInbox: false,
      favorite: false,
      archivedAt: null,
      collapsed: false,
      ...(teamId === null ? {} : { teamId }),
    };
    return [
      {
        id: this.#context.newId(),
        type: "put",
        target: { kind: "project", value: project },
      },
    ];
  }

  /** Commands creating a section at the end of a project. */
  addSection(projectId: string, name: string): Command[] {
    const siblings = Lookup.live(this.#context.state.section).filter(
      (section) => section.projectId === projectId,
    );
    const section: Section = {
      ...new EntityActions(this.#context).base(),
      projectId,
      name,
      order: Lookup.keyAfterLast(siblings),
      archivedAt: null,
      collapsed: false,
    };
    return [
      {
        id: this.#context.newId(),
        type: "put",
        target: { kind: "section", value: section },
      },
    ];
  }

  /** Commands writing what a project is about. */
  describe(id: string, description: string): Command[] {
    return [
      new EntityActions(this.#context).update({
        kind: "project",
        id,
        changes: { description },
      }),
    ];
  }

  /** Commands archiving a project, which hides it and its tasks, or bringing it back. */
  setArchived(projectId: string, archived: boolean): Command[] {
    return [
      new EntityActions(this.#context).update({
        kind: "project",
        id: projectId,
        changes: {
          archivedAt: archived ? this.#context.now.toISOString() : null,
        },
      }),
    ];
  }
}
