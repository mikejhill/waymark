/** @file Cross-entity rules checked after every command: references, nesting depth, and the Inbox. */

import type {
  Comment,
  Label,
  Notification,
  Project,
  Section,
  Task,
} from "@waymark/core";

import { CommandError } from "./errors.js";
import type {
  Change,
  Entity,
  EntityKind,
  EntityMap,
  WorkspaceState,
} from "./state.js";

/** Tasks nest at most this many levels below a top-level task. */
export const MAX_TASK_DEPTH = 4;

/** Projects nest at most this many levels below a top-level project. */
export const MAX_PROJECT_DEPTH = 3;

/** Throw an invalid-command error. */
function fail(message: string): never {
  throw new CommandError("invalid", message);
}

/** Count ancestors through `parentOf`, failing on a cycle or when deeper than `max`. */
function depth(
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
      fail(`${what} can nest at most ${String(max)} levels deep`);
    }
  }
  return levels;
}

/** Check a task's project, section, and parent. */
function validateTask(state: WorkspaceState, task: Task): void {
  if (!state.project.has(task.projectId)) {
    fail(`Task "${task.title}" is in a project that does not exist`);
  }
  const section =
    task.sectionId === null ? null : state.section.get(task.sectionId);
  if (
    section === undefined ||
    (section !== null && section.projectId !== task.projectId)
  ) {
    fail(`Task "${task.title}" is in a section of another project`);
  }
  const parent = task.parentId === null ? null : state.task.get(task.parentId);
  if (
    parent === undefined ||
    (parent !== null && parent.projectId !== task.projectId)
  ) {
    fail(`A sub-task must be in the same project as its parent`);
  }
  depth(
    task.id,
    (id) => state.task.get(id)?.parentId,
    MAX_TASK_DEPTH,
    "Sub-tasks",
  );
}

/** Check that a team exists, when there is one. */
function requireTeam(
  state: WorkspaceState,
  { teamId = null }: { readonly teamId?: string | null | undefined },
): void {
  if (teamId !== null && !state.team.has(teamId)) {
    fail("That team does not exist");
  }
}

/** Check that a project's folder is in its team. */
function validateFolderOf(state: WorkspaceState, project: Project): void {
  const { folderId = null, teamId = null } = project;
  if (
    folderId !== null &&
    (teamId === null || state.folder.get(folderId)?.teamId !== teamId)
  ) {
    fail(`Project "${project.name}" is in a folder of another team`);
  }
}

/** Whether a project is in a team. */
function inTeam(project: Project | undefined): boolean {
  return (project?.teamId ?? null) !== null;
}

/** Check the rules for a project in a team: shared as part of it, and in a folder at most. */
function validateTeamProject(state: WorkspaceState, project: Project): void {
  requireTeam(state, project);
  validateFolderOf(state, project);
  if (!inTeam(project)) {
    return;
  }
  if (project.isInbox) {
    fail("The Inbox cannot be in a team");
  }
  if ([...state.member.values()].some((m) => m.projectId === project.id)) {
    fail("Stop sharing this project with people before moving it to a team");
  }
  if (
    project.parentId !== null ||
    [...state.project.values()].some((p) => p.parentId === project.id)
  ) {
    fail("Projects in a team go in folders, not inside each other");
  }
}

/** Check that a project's parent exists and is not in a team. */
function validateParent(state: WorkspaceState, project: Project): void {
  if (project.parentId !== null && !state.project.has(project.parentId)) {
    fail(`Project "${project.name}" is inside a project that does not exist`);
  }
  if (inTeam(state.project.get(project.parentId ?? ""))) {
    fail("Projects in a team go in folders, not inside each other");
  }
}

/** Check a project's parent and the Inbox rules. */
function validateProject(state: WorkspaceState, project: Project): void {
  if (project.isInbox) {
    const inboxes = [...state.project.values()].filter((p) => p.isInbox);
    if (
      inboxes.length > 1 ||
      project.parentId !== null ||
      project.archivedAt !== null ||
      project.deletedAt !== null
    ) {
      fail(
        "There is exactly one Inbox; it cannot be nested, archived, or deleted",
      );
    }
    if (project.name !== "Inbox") {
      fail("The Inbox cannot be renamed");
    }
  }
  validateParent(state, project);
  validateTeamProject(state, project);
  depth(
    project.id,
    (id) => state.project.get(id)?.parentId,
    MAX_PROJECT_DEPTH,
    "Projects",
  );
}

/** Check a section's project. */
function validateSection(state: WorkspaceState, section: Section): void {
  if (!state.project.has(section.projectId)) {
    fail(`Section "${section.name}" is in a project that does not exist`);
  }
}

/** Check that a comment's task or project exists. */
function validateComment(state: WorkspaceState, comment: Comment): void {
  const exists =
    comment.taskId === null
      ? state.project.has(comment.projectId ?? "")
      : state.task.has(comment.taskId);
  if (!exists) {
    fail("A comment must be on a task or project that exists");
  }
}

/** Check that a label name is unique among personal labels or in its team, ignoring case and trashed labels. */
function validateLabel(state: WorkspaceState, label: Label): void {
  requireTeam(state, label);
  const clash = [...state.label.values()].some(
    (other) =>
      other.id !== label.id &&
      (other.teamId ?? null) === (label.teamId ?? null) &&
      other.deletedAt === null &&
      label.deletedAt === null &&
      other.name.toLowerCase() === label.name.toLowerCase(),
  );
  if (clash) {
    fail(`A label named "${label.name}" already exists`);
  }
}

/** Check that a notification's task exists. */
function validateNotification(
  state: WorkspaceState,
  notification: Notification,
): void {
  if (notification.taskId !== null && !state.task.has(notification.taskId)) {
    fail("A notification must be about a task that exists");
  }
}

/** The check for each kind that has one. */
const CHECKS: {
  readonly [K in EntityKind]?: (
    state: WorkspaceState,
    entity: EntityMap[K],
  ) => void;
} = {
  task: validateTask,
  project: validateProject,
  section: validateSection,
  folder: requireTeam,
  view: requireTeam,
  template: requireTeam,
  label: validateLabel,
  comment: validateComment,
  notification: validateNotification,
};

/** Check every changed entity; purges need no check. */
export function validateChanges(
  state: WorkspaceState,
  changes: readonly Change[],
): void {
  for (const { kind, entity } of changes) {
    // A change pairs a kind with an entity of that kind, which the union cannot express.
    const check = CHECKS[kind] as
      ((state: WorkspaceState, entity: Entity) => void) | undefined;
    if (entity !== null) {
      check?.(state, entity);
    }
  }
}
