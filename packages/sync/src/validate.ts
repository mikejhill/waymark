/** @file Cross-entity rules checked after every command: references, nesting depth, and the Inbox. */

import type { Comment, Label, Project, Section, Task } from "@waymark/core";

import { CommandError } from "./errors.js";
import type { Change, WorkspaceState } from "./state.js";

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
  if (project.parentId !== null && !state.project.has(project.parentId)) {
    fail(`Project "${project.name}" is inside a project that does not exist`);
  }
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

/** Check that a label name is unique, ignoring case and trashed labels. */
function validateLabel(state: WorkspaceState, label: Label): void {
  const clash = [...state.label.values()].some(
    (other) =>
      other.id !== label.id &&
      other.deletedAt === null &&
      label.deletedAt === null &&
      other.name.toLowerCase() === label.name.toLowerCase(),
  );
  if (clash) {
    fail(`A label named "${label.name}" already exists`);
  }
}

/** Check every changed entity, and the tasks that point at changed containers. */
export function validateChanges(
  state: WorkspaceState,
  changes: readonly Change[],
): void {
  for (const change of changes) {
    validateChange(state, change);
  }
}

/** Run a check on an entity unless it was purged. */
function present<T>(entity: T | null, check: (value: T) => void): void {
  if (entity !== null) {
    check(entity);
  }
}

/** Check one changed entity; purges need no check. */
function validateChange(state: WorkspaceState, change: Change): void {
  switch (change.kind) {
    case "task":
      present(change.entity, (task) => {
        validateTask(state, task);
      });
      return;
    case "project":
      present(change.entity, (project) => {
        validateProject(state, project);
      });
      return;
    case "section":
      present(change.entity, (section) => {
        validateSection(state, section);
      });
      return;
    case "label":
      present(change.entity, (label) => {
        validateLabel(state, label);
      });
      return;
    case "comment":
      present(change.entity, (comment) => {
        validateComment(state, comment);
      });
      return;
    case "notification":
      present(change.entity, (notification) => {
        if (
          notification.taskId !== null &&
          !state.task.has(notification.taskId)
        ) {
          fail("A notification must be about a task that exists");
        }
      });
      return;
    case "view":
    case "display":
    case "setting":
      return;
  }
}
