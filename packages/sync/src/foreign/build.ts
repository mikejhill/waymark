/** @file Turns lists from another task manager into an archive, which is then imported like any other. */

import {
  compareKeys,
  keyBetween,
  type Project,
  type Task,
} from "@waymark/core";

import { ARCHIVE_VERSION, archiveSchema, type Archive } from "../archive.js";
import { inPieces } from "../pieces.js";
import { MAX_COMMENT } from "../schemas.js";
import { MAX_TASK_DEPTH } from "../validate.js";
import { below, type ForeignList, type ForeignTask } from "./list.js";

const MAX_NAME = 120;
const MAX_TITLE = 500;
const MAX_DESCRIPTION = 16_000;
const MAX_LABEL = 60;
const MAX_LABELS = 50;
const MAX_REMINDERS = 20;

/** A section as an archive holds it. */
type Section = Archive["entities"]["section"][number];

/** A label as an archive holds it. */
type Label = Archive["entities"]["label"][number];

/** A comment as an archive holds it. */
type Comment = Archive["entities"]["comment"][number];

/** A date and time as it is stored; `otherwise` when it is not one. */
function timestamp(text: string | null, otherwise: string): string {
  // Calendars leave the dashes and colons out, which the parser does not take.
  const iso = (text ?? "").replace(
    /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)/,
    "$1-$2-$3T$4:$5:$6",
  );
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? otherwise : new Date(ms).toISOString();
}

/** Text as a name; "Untitled" when there is none. */
function nameFrom(text: string): string {
  const name = text.trim().slice(0, MAX_NAME);
  return name === "" ? "Untitled" : name;
}

/** A label's name without what a task line could not hold; empty when nothing is left. */
function labelName(name: string): string {
  return name
    .trim()
    .replace(/[\s@#{}]+/g, "-")
    .replace(/^-/, "")
    .slice(0, MAX_LABEL);
}

/** The tasks a task is inside, from the top, no more than may be. Tasks in a circle are in none. */
function ancestors(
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

/** Collects the entities. */
class Builder {
  readonly #now: string;
  readonly #projects: Project[] = [];
  readonly #folders = new Map<string, string>();
  readonly #sections: Section[] = [];
  readonly #labels = new Map<string, Label>();
  readonly #tasks: Task[] = [];
  readonly #comments: Comment[] = [];
  #order: string | null = null;
  #count = 0;

  constructor(now: string) {
    this.#now = now;
  }

  /** A new id. */
  #id(): string {
    this.#count++;
    return String(this.#count);
  }

  /** What every entity has. */
  #base(): Pick<Project, "id" | "createdAt" | "updatedAt" | "deletedAt"> {
    return {
      id: this.#id(),
      createdAt: this.#now,
      updatedAt: this.#now,
      deletedAt: null,
    };
  }

  /** A place after everything before it. */
  #next(): string {
    this.#order = keyBetween(this.#order, null);
    return this.#order;
  }

  /** Add a project; returns its id. */
  #project(more: Pick<Project, "name"> & Partial<Project>): string {
    const project: Project = {
      ...this.#base(),
      description: "",
      color: "slate",
      parentId: null,
      order: this.#next(),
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
      this.#folders.get(name) ?? this.#project({ name: nameFrom(name) });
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
      name: nameFrom(name),
      description: below(name.trim().length > MAX_NAME ? name : "", [
        description,
      ]).slice(0, MAX_DESCRIPTION),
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
          ...this.#base(),
          projectId,
          name: nameFrom(name),
          order: this.#next(),
          archivedAt: null,
          collapsed: false,
        };
        this.#sections.push(section);
        return [name, section.id];
      }),
    );
  }

  /** The label for a name, made the first time. */
  #label(name: string): string {
    const key = name.toLowerCase();
    const label = this.#labels.get(key) ?? {
      ...this.#base(),
      name,
      color: "slate",
      order: this.#next(),
      favorite: false,
    };
    this.#labels.set(key, label);
    return label.name;
  }

  /** Names as labels, and those that are too many for one task. */
  #labelled(names: readonly string[]): {
    readonly labels: readonly string[];
    readonly more: readonly string[];
  } {
    const labels = [
      ...new Set(
        names
          .map(labelName)
          .filter((name) => name !== "")
          .map((name) => this.#label(name)),
      ),
    ];
    return {
      labels: labels.slice(0, MAX_LABELS),
      more: labels.slice(MAX_LABELS),
    };
  }

  /** Add a list. */
  add(list: ForeignList): void {
    const projectId = this.#projectOf(list);
    const sections = this.#sectionIds(projectId, list);
    // Of tasks with one id, the first can have sub-tasks.
    const byId = new Map(list.tasks.toReversed().map((t) => [t.id, t]));
    const ids = new Map(list.tasks.map((task) => [task, this.#id()]));
    for (const task of list.tasks) {
      const above = ancestors(task, byId);
      const parent = above.at(-1);
      // A sub-task is in the section of the task at the top.
      const { section } = above[0] ?? task;
      this.#task(task, {
        id: ids.get(task) ?? "",
        projectId,
        parentId: parent === undefined ? null : (ids.get(parent) ?? null),
        sectionId: section === null ? null : (sections.get(section) ?? null),
      });
    }
  }

  /** Add a task and its comments. */
  #task(
    task: ForeignTask,
    position: Pick<Task, "id" | "projectId" | "parentId" | "sectionId">,
  ): void {
    const title = task.title.trim().replace(/\s+/g, " ");
    const tooLong = title.length > MAX_TITLE;
    const { labels, more } = this.#labelled(task.labels);
    // What is too long for the description goes on in comments.
    const [description = "", ...rest] = inPieces(
      below(tooLong ? title : "", [
        task.description.trim(),
        more.length === 0 ? "" : `Labels: ${more.join(", ")}`,
      ]),
      MAX_DESCRIPTION,
    );
    this.#tasks.push({
      ...this.#base(),
      ...position,
      title: title === "" ? "Untitled" : title.slice(0, MAX_TITLE),
      description,
      order: this.#next(),
      priority: task.priority,
      labels,
      due: task.due,
      deadline: task.deadline,
      durationMinutes: task.durationMinutes,
      reminders: task.reminders.slice(0, MAX_REMINDERS),
      uncompletable: task.uncompletable,
      completedAt:
        task.completedAt === null
          ? null
          : timestamp(task.completedAt, this.#now),
      completionCount: 0,
      collapsed: false,
    });
    this.#comment(position.id, [
      ...rest.map((body) => ({ body, at: this.#now })),
      ...task.comments
        .map(({ body, at }) => ({ body, at: timestamp(at, this.#now) }))
        .sort((a, b) => compareKeys(a.at, b.at)),
    ]);
  }

  /** Add comments in order, each as many as it takes, and none at the same moment as another. */
  #comment(
    taskId: string,
    comments: readonly { readonly body: string; readonly at: string }[],
  ): void {
    let last = 0;
    for (const { body, at } of comments) {
      for (const piece of inPieces(body.trim(), MAX_COMMENT)) {
        last = Math.max(Date.parse(at), last + 1);
        this.#comments.push({
          ...this.#base(),
          createdAt: new Date(last).toISOString(),
          taskId,
          projectId: null,
          body: piece,
          attachments: [],
        });
      }
    }
  }

  /** Everything that was added. */
  archive(): Archive {
    return archiveSchema.parse({
      format: "waymark",
      version: ARCHIVE_VERSION,
      exportedAt: this.#now,
      user: { id: "", name: "" },
      entities: {
        project: this.#projects,
        section: this.#sections,
        label: [...this.#labels.values()],
        task: this.#tasks,
        comment: this.#comments,
      },
    });
  }
}

/** Lists from another task manager as an archive. */
export function foreignArchive(
  lists: readonly ForeignList[],
  now: Date,
): Archive {
  const builder = new Builder(now.toISOString());
  for (const list of lists) {
    builder.add(list);
  }
  return builder.archive();
}
