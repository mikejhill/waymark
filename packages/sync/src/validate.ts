/** @file Cross-entity rules checked after every command: references, nesting depth, and the Inbox. */

import type {
  Comment,
  Label,
  Notification,
  Project,
  Section,
  Task,
} from "@waymark/core";

import { CommandError } from "./errors.ts";
import { FocusMarks } from "./focus.ts";
import type {
  Change,
  Entity,
  EntityKind,
  EntityMap,
  WorkspaceState,
} from "./state.ts";

/** Tasks nest at most this many levels below a top-level task. */
export const MAX_TASK_DEPTH = 4;

/** Projects nest at most this many levels below a top-level project. */
export const MAX_PROJECT_DEPTH = 3;

/** Checks changed entities against the workspace they are in. */
export class Validator {
  readonly #state: WorkspaceState;

  /** The check for each kind that has one. */
  readonly #checks: {
    readonly [K in EntityKind]?: (entity: EntityMap[K]) => void;
  } = {
    task: (task) => {
      this.#validateTask(task);
    },
    project: (project) => {
      this.#validateProject(project);
    },
    section: (section) => {
      this.#validateSection(section);
    },
    folder: (item) => {
      this.#requireTeam(item);
    },
    view: (item) => {
      this.#requireTeam(item);
    },
    template: (item) => {
      this.#requireTeam(item);
    },
    label: (label) => {
      this.#validateLabel(label);
    },
    comment: (comment) => {
      this.#validateComment(comment);
    },
    setting: ({ id, value }) => {
      if (id === "focus" && !FocusMarks.fits(value)) {
        Validator.#fail("That is too much to focus on in one day.");
      }
    },
    notification: (notification) => {
      this.#validateNotification(notification);
    },
  };

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Check every changed entity; purges need no check. */
  check(changes: readonly Change[]): void {
    for (const { kind, entity } of changes) {
      // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- a change pairs a kind with an entity of that kind, which the union cannot say
      const check = this.#checks[kind] as
        ((entity: Entity) => void) | undefined;
      if (entity !== null) {
        check?.(entity);
      }
    }
  }

  /** Throw an invalid-command error. */
  static #fail(message: string): never {
    throw new CommandError("invalid", message);
  }

  /** Count ancestors through `parentOf`, failing on a cycle or when deeper than `max`. */
  static #depth(
    id: string,
    parentOf: (id: string) => string | null | undefined,
    max: number,
    what: string,
  ): number {
    let levels = 0;
    for (
      let parent = parentOf(id);
      parent !== null && parent !== undefined;
      parent = parentOf(parent)
    ) {
      levels++;
      if (parent === id || levels > max) {
        Validator.#fail(`${what} can nest at most ${String(max)} levels deep`);
      }
    }
    return levels;
  }

  /** Check a task's project, section, and parent. */
  #validateTask(task: Task): void {
    if (!this.#state.project.has(task.projectId)) {
      Validator.#fail(
        `Task "${task.title}" is in a project that does not exist`,
      );
    }
    const section =
      task.sectionId === null ? null : this.#state.section.get(task.sectionId);
    if (
      section === undefined ||
      (section !== null && section.projectId !== task.projectId)
    ) {
      Validator.#fail(
        `Task "${task.title}" is in a section of another project`,
      );
    }
    const parent =
      task.parentId === null ? null : this.#state.task.get(task.parentId);
    if (
      parent === undefined ||
      (parent !== null && parent.projectId !== task.projectId)
    ) {
      Validator.#fail(`A sub-task must be in the same project as its parent`);
    }
    Validator.#depth(
      task.id,
      (id) => this.#state.task.get(id)?.parentId,
      MAX_TASK_DEPTH,
      "Sub-tasks",
    );
  }

  /** Check that a team exists, when there is one. */
  #requireTeam({
    teamId = null,
  }: {
    readonly teamId?: string | null | undefined;
  }): void {
    if (teamId !== null && !this.#state.team.has(teamId)) {
      Validator.#fail("That team does not exist");
    }
  }

  /** Check that a project's folder is in its team. */
  #validateFolderOf(project: Project): void {
    const { folderId = null, teamId = null } = project;
    if (
      folderId !== null &&
      (teamId === null || this.#state.folder.get(folderId)?.teamId !== teamId)
    ) {
      Validator.#fail(
        `Project "${project.name}" is in a folder of another team`,
      );
    }
  }

  /** Whether a project is in a team. */
  static #inTeam(project: Project | undefined): boolean {
    return (project?.teamId ?? null) !== null;
  }

  /** Check the rules for a project in a team: shared as part of it, and in a folder at most. */
  #validateTeamProject(project: Project): void {
    this.#requireTeam(project);
    this.#validateFolderOf(project);
    if (!Validator.#inTeam(project)) {
      return;
    }
    if (project.isInbox) {
      Validator.#fail("The Inbox cannot be in a team");
    }
    if (
      [...this.#state.member.values()].some((m) => m.projectId === project.id)
    ) {
      Validator.#fail(
        "Stop sharing this project with people before moving it to a team",
      );
    }
    if (
      project.parentId !== null ||
      [...this.#state.project.values()].some((p) => p.parentId === project.id)
    ) {
      Validator.#fail(
        "Projects in a team go in folders, not inside each other",
      );
    }
  }

  /** Check that a project's parent exists and is not in a team. */
  #validateParent(project: Project): void {
    if (
      project.parentId !== null &&
      !this.#state.project.has(project.parentId)
    ) {
      Validator.#fail(
        `Project "${project.name}" is inside a project that does not exist`,
      );
    }
    if (Validator.#inTeam(this.#state.project.get(project.parentId ?? ""))) {
      Validator.#fail(
        "Projects in a team go in folders, not inside each other",
      );
    }
  }

  /** Check a project's parent and the Inbox rules. */
  #validateProject(project: Project): void {
    if (project.isInbox) {
      const inboxes = [...this.#state.project.values()].filter(
        (p) => p.isInbox,
      );
      if (
        inboxes.length > 1 ||
        project.parentId !== null ||
        project.archivedAt !== null ||
        project.deletedAt !== null
      ) {
        Validator.#fail(
          "There is exactly one Inbox; it cannot be nested, archived, or deleted",
        );
      }
      if (project.name !== "Inbox") {
        Validator.#fail("The Inbox cannot be renamed");
      }
    }
    this.#validateParent(project);
    this.#validateTeamProject(project);
    Validator.#depth(
      project.id,
      (id) => this.#state.project.get(id)?.parentId,
      MAX_PROJECT_DEPTH,
      "Projects",
    );
  }

  /** Check a section's project. */
  #validateSection(section: Section): void {
    if (!this.#state.project.has(section.projectId)) {
      Validator.#fail(
        `Section "${section.name}" is in a project that does not exist`,
      );
    }
  }

  /** Check that a comment's task or project exists. */
  #validateComment(comment: Comment): void {
    const exists =
      comment.taskId === null
        ? this.#state.project.has(comment.projectId ?? "")
        : this.#state.task.has(comment.taskId);
    if (!exists) {
      Validator.#fail("A comment must be on a task or project that exists");
    }
  }

  /** Check that a label name is unique among personal labels or in its team, ignoring case and trashed labels. */
  #validateLabel(label: Label): void {
    this.#requireTeam(label);
    const clash = [...this.#state.label.values()].some(
      (other) =>
        other.id !== label.id &&
        (other.teamId ?? null) === (label.teamId ?? null) &&
        other.deletedAt === null &&
        label.deletedAt === null &&
        other.name.toLowerCase() === label.name.toLowerCase(),
    );
    if (clash) {
      Validator.#fail(`A label named "${label.name}" already exists`);
    }
  }

  /** Check that a notification's task exists. */
  #validateNotification(notification: Notification): void {
    if (
      notification.taskId !== null &&
      !this.#state.task.has(notification.taskId)
    ) {
      Validator.#fail("A notification must be about a task that exists");
    }
  }
}
