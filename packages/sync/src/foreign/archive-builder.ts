/** @file Turns lists from another task manager into an archive, which is then imported like any other. */

import { type Project } from "@waymark/core";

import { ARCHIVE_VERSION, Archives, type Archive } from "../archive.ts";
import { MAX_TASK_DEPTH } from "../validate.ts";
import { ArchiveLabels } from "./archive-labels.ts";
import { ArchiveTasks } from "./archive-tasks.ts";
import { Fresh } from "./fresh.ts";
import { ForeignTasks, type ForeignList, type ForeignTask } from "./list.ts";

/** A section as an archive holds it. */
type Section = Archive["entities"]["section"][number];

/** Makes an archive from lists. */
export class ArchiveBuilder {
  static readonly #maxName = 120;
  static readonly #maxDescription = 16_000;

  readonly #fresh: Fresh;
  readonly #projects: Project[] = [];
  readonly #folders = new Map<string, string>();
  readonly #sections: Section[] = [];
  readonly #labels: ArchiveLabels;
  readonly #tasks: ArchiveTasks;

  constructor(now: string) {
    this.#fresh = new Fresh(now);
    this.#labels = new ArchiveLabels(this.#fresh);
    this.#tasks = new ArchiveTasks(this.#fresh, this.#labels);
  }

  /** Lists from another task manager as an archive. */
  static build(lists: readonly ForeignList[], now: Date): Archive {
    const builder = new ArchiveBuilder(now.toISOString());
    for (const list of lists) {
      builder.add(list);
    }
    return builder.archive();
  }

  /** Add a project; returns its id. */
  #project(more: Pick<Project, "name"> & Partial<Project>): string {
    const project: Project = {
      ...this.#fresh.base(),
      description: "",
      color: "slate",
      parentId: null,
      order: this.#fresh.next(),
      isInbox: false,
      favorite: false,
      archivedAt: null,
      collapsed: false,
      ...more,
    };
    this.#projects.push(project);
    return project.id;
  }

  /** The project for a folder, made the first time. */
  #folder(name: string): string {
    const id =
      this.#folders.get(name) ??
      this.#project({ name: ArchiveBuilder.#nameFrom(name) });
    this.#folders.set(name, id);
    return id;
  }

  /** The project a list becomes; the Inbox for one of that name. */
  #projectOf({ name, description, folder }: ForeignList): string {
    if (name.trim().toLowerCase() === "inbox") {
      return (
        this.#projects.find(({ isInbox }) => isInbox)?.id ??
        this.#project({ name: "Inbox", isInbox: true })
      );
    }
    return this.#project({
      parentId: folder === null ? null : this.#folder(folder),
      name: ArchiveBuilder.#nameFrom(name),
      description: ForeignTasks.below(
        name.trim().length > ArchiveBuilder.#maxName ? name : "",
        [description],
      ).slice(0, ArchiveBuilder.#maxDescription),
    });
  }

  /** A list's sections by name. */
  #sectionIds(projectId: string, list: ForeignList): Map<string, string> {
    const names = new Set([
      ...list.sections,
      ...list.tasks.flatMap(({ section }) => section ?? []),
    ]);
    return new Map(
      [...names].map((name) => {
        const section: Section = {
          ...this.#fresh.base(),
          projectId,
          name: ArchiveBuilder.#nameFrom(name),
          order: this.#fresh.next(),
          archivedAt: null,
          collapsed: false,
        };
        this.#sections.push(section);
        return [name, section.id];
      }),
    );
  }

  /** Add a list. */
  add(list: ForeignList): void {
    const projectId = this.#projectOf(list);
    const sections = this.#sectionIds(projectId, list);
    // Of tasks with one id, the first can have sub-tasks.
    const byId = new Map(list.tasks.toReversed().map((t) => [t.id, t]));
    const ids = new Map(list.tasks.map((task) => [task, this.#fresh.id()]));
    for (const task of list.tasks) {
      const above = ArchiveBuilder.#ancestors(task, byId);
      const parent = above.at(-1);
      // A sub-task is in the section of the task at the top.
      const { section } = above[0] ?? task;
      this.#tasks.add(task, {
        id: ids.get(task) ?? "",
        projectId,
        parentId: parent === undefined ? null : (ids.get(parent) ?? null),
        sectionId: section === null ? null : (sections.get(section) ?? null),
      });
    }
  }

  /** Everything that was added. */
  archive(): Archive {
    return Archives.schema.parse({
      format: "waymark",
      version: ARCHIVE_VERSION,
      exportedAt: this.#fresh.now,
      user: { id: "", name: "" },
      entities: {
        project: this.#projects,
        section: this.#sections,
        label: this.#labels.all,
        task: this.#tasks.all,
        comment: this.#tasks.comments,
      },
    });
  }

  /** The tasks a task is inside, from the top, no more than may be. Tasks in a circle are in none. */
  static #ancestors(
    task: ForeignTask,
    byId: ReadonlyMap<string, ForeignTask>,
  ): ForeignTask[] {
    const above: ForeignTask[] = [];
    let parent = byId.get(task.parentId ?? "");
    while (parent !== undefined) {
      if (parent.id === task.id || above.includes(parent)) {
        return [];
      }
      above.unshift(parent);
      parent = byId.get(parent.parentId ?? "");
    }
    return above.slice(0, MAX_TASK_DEPTH);
  }

  /** Text as a name; "Untitled" when there is none. */
  static #nameFrom(text: string): string {
    const name = text.trim().slice(0, ArchiveBuilder.#maxName);
    return name === "" ? "Untitled" : name;
  }
}
