/** @file What adding an archive to a workspace changes. */

import type { Project, Task } from "@waymark/core";

import type { Archive } from "./archive.ts";
import type { ImportOptions } from "./imported-comments.ts";
import { ImportedComments } from "./imported-comments.ts";
import { ImportedSettings } from "./imported-settings.ts";
import { NewIds } from "./new-ids.ts";
import { Places } from "./places.ts";
import type { Change, WorkspaceState } from "./state.ts";

/** What an import adds. */
export interface ImportPlan {
  readonly changes: readonly Change[];
  readonly completions: Archive["completions"];
  /** How many things were left out because what they belong to is not in the archive. */
  readonly skipped: number;
}

/**
 * Turns an archive into changes that add to a workspace. Everything gets a new id, so an
 * import never touches what is there, even in the workspace the archive came from.
 */
export class Importer {
  readonly #state: WorkspaceState;
  readonly #archive: Archive;
  readonly #options: ImportOptions;
  readonly #ids: NewIds;

  constructor(state: WorkspaceState, archive: Archive, options: ImportOptions) {
    this.#state = state;
    this.#archive = archive;
    this.#options = options;
    this.#ids = new NewIds(state, archive, () => options.newId());
  }

  /** Work out what adding an archive to a workspace changes. */
  static plan(
    state: WorkspaceState,
    archive: Archive,
    options: ImportOptions,
  ): ImportPlan {
    return new Importer(state, archive, options).plan();
  }

  /** Everything the import adds. */
  plan(): ImportPlan {
    const { entities, completions } = this.#archive;
    const inTeam = (item: {
      readonly teamId?: string | null | undefined;
    }): { teamId: string | null } => ({
      teamId: this.#ids.id("team", item.teamId),
    });
    const state = this.#state;
    const settings = new ImportedSettings(state, this.#archive, this.#ids);
    const own = <T extends { teamId?: string | null | undefined }>(
      map: ReadonlyMap<string, T>,
    ): T[] => [...map.values()].filter((entity) => NewIds.isPersonal(entity));
    const after = <
      T extends {
        readonly id: string;
        readonly order: string;
        readonly teamId?: string | null | undefined;
      },
    >(
      items: readonly T[],
      existing: Iterable<{ readonly order: string }>,
    ): T[] => [
      ...items.filter((item) => !NewIds.isPersonal(item)),
      ...Places.after(
        items.filter((entity) => NewIds.isPersonal(entity)),
        existing,
      ),
    ];
    const labels = this.#ids
      .renewed("label", entities.label, inTeam)
      .filter(({ id }) => !state.label.has(id));
    return {
      changes: [
        ...Importer.#changes(
          "team",
          Places.after(
            this.#ids.renewed("team", entities.team),
            state.team.values(),
          ),
        ),
        ...Importer.#changes(
          "folder",
          this.#ids.renewed("folder", entities.folder, (folder) => ({
            teamId: this.#ids.id("team", folder.teamId) ?? "",
          })),
        ),
        ...Importer.#changes("project", this.#projects()),
        ...Importer.#changes("section", this.#sections()),
        ...Importer.#changes("label", after(labels, own(state.label))),
        ...Importer.#changes(
          "view",
          after(
            this.#ids.renewed("view", entities.view, inTeam),
            own(state.view),
          ),
        ),
        ...Importer.#changes(
          "template",
          after(
            this.#ids.renewed("template", entities.template, inTeam),
            own(state.template),
          ),
        ),
        ...Importer.#changes("task", this.#tasks()),
        ...Importer.#changes("display", settings.displays()),
        ...Importer.#changes("setting", settings.settings()),
        ...Importer.#changes(
          "comment",
          new ImportedComments(
            state.userId,
            this.#archive,
            this.#ids,
            this.#options,
          ).comments(),
        ),
      ],
      completions: completions.map((tally) => ({
        ...tally,
        projectId: this.#ids.id("project", tally.projectId),
      })),
      skipped: this.#ids.skipped,
    };
  }

  /** Entities of one kind as changes. */
  static #changes(
    kind: Change["kind"],
    entities: readonly { readonly id: string }[],
  ): Change[] {
    return entities.map(
      (entity) =>
        // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- each caller passes entities of the kind it names
        ({ kind, id: entity.id, entity }) as Change,
    );
  }

  /** Projects, with those at the top level after the user's own. */
  #projects(): Project[] {
    const projects = this.#ids.renewed(
      "project",
      this.#archive.entities.project.filter(({ isInbox }) => !isInbox),
      ({ parentId, teamId, folderId }) => ({
        parentId: this.#ids.id("project", parentId),
        teamId: this.#ids.id("team", teamId),
        folderId:
          this.#ids.id("team", teamId) === null
            ? null
            : this.#ids.id("folder", folderId),
      }),
    );
    const atTop = (project: Project): boolean =>
      project.parentId === null && NewIds.isPersonal(project);
    return [
      ...projects.filter((project) => !atTop(project)),
      ...Places.after(
        projects.filter(atTop),
        [...this.#state.project.values()].filter(
          (project) => atTop(project) && !project.isInbox,
        ),
      ),
    ];
  }

  /** Sections, with the Inbox's after those it has. */
  #sections(): Archive["entities"]["section"][number][] {
    const inInbox = ({ projectId }: { readonly projectId: string }): boolean =>
      projectId === this.#ids.inboxId;
    const sections = this.#ids.renewed(
      "section",
      this.#archive.entities.section,
      ({ projectId }) => ({
        projectId: this.#ids.id("project", projectId) ?? "",
      }),
    );
    return [
      ...sections.filter((section) => !inInbox(section)),
      ...Places.after(
        sections.filter(inInbox),
        [...this.#state.section.values()].filter(inInbox),
      ),
    ];
  }

  /** Tasks, with the Inbox's after those it has. Only the user keeps tasks given to them. */
  #tasks(): Task[] {
    const loose = (task: Task): boolean =>
      task.projectId === this.#ids.inboxId &&
      task.parentId === null &&
      task.sectionId === null;
    const { user } = this.#archive;
    const { section, task: all } = this.#archive.entities;
    const projectOf = (task: Task): string =>
      this.#ids.id("project", task.projectId) ?? this.#ids.inboxId;
    const sectionIn = new Map(
      section.map(({ id, projectId }) => [
        id,
        this.#ids.id("project", projectId),
      ]),
    );
    const parentIn = new Map(all.map((task) => [task.id, projectOf(task)]));
    const tasks = this.#ids.renewed("task", all, (task) => {
      const projectId = projectOf(task);
      // What is not in the task's own project cannot hold it.
      const inside = (
        kind: "section" | "task",
        id: string | null,
        places: ReadonlyMap<string, string | null>,
      ): string | null =>
        places.get(id ?? "") === projectId ? this.#ids.id(kind, id) : null;
      return {
        projectId,
        sectionId: inside("section", task.sectionId, sectionIn),
        parentId: inside("task", task.parentId, parentIn),
        assigneeId: task.assigneeId === user.id ? this.#state.userId : null,
      };
    });
    return [
      ...tasks.filter((task) => !loose(task)),
      ...Places.after(
        tasks.filter(loose),
        [...this.#state.task.values()].filter(loose),
      ),
    ];
  }
}
