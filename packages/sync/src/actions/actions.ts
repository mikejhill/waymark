/** @file Build the commands behind each action on tasks, projects, sections, and labels (P3, P4). */

import {
  compareKeys,
  formatIsoDate,
  keyBetween,
  type Due,
  type Label,
  type Priority,
  type Project,
  type SavedView,
  type Section,
  type Task,
  type TaskDraft,
} from "@waymark/core";

import { occurrenceOf, type Command, type UpdateTarget } from "../commands.js";
import { inboxOf, type EntityKind, type WorkspaceState } from "../state.js";
import { localDate } from "./context.js";
import { keyAfterLast, live, projectNamed } from "./entities.js";
import { assigneeIn } from "./people.js";

/** What every command builder needs. */
export interface ActionContext {
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly newId: () => string;
}

/** Defaults for tasks added from a view. */
export interface AddDefaults {
  readonly projectId: string | null;
  readonly sectionId: string | null;
  readonly due: "today" | Due | null;
  readonly labels: readonly string[];
}

/** Where a new task goes, beyond what its line says. */
export interface Placement {
  readonly parentId?: string | null;
  readonly sectionId?: string | null;
  readonly description?: string;
}

/** Fields every new entity starts with. */
export function base(context: ActionContext): {
  id: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: null;
} {
  const at = context.now.toISOString();
  return { id: context.newId(), createdAt: at, updatedAt: at, deletedAt: null };
}

/** Find a live section of a project by name, ignoring case; of several, the one at hand. */
export function sectionNamed(
  state: WorkspaceState,
  projectId: string,
  name: string,
  atHand: string | null,
): Section | undefined {
  const lower = name.toLowerCase();
  const named = live(state.section).filter(
    (section) =>
      section.projectId === projectId && section.name.toLowerCase() === lower,
  );
  return named.find((section) => section.id === atHand) ?? named[0];
}

/** Commands creating the labels a task uses that do not exist yet, and the labels' canonical names. */
export function ensureLabels(
  context: ActionContext,
  names: readonly string[],
): { commands: Command[]; names: string[] } {
  const existing = live(context.state.label);
  const commands: Command[] = [];
  const canonical: string[] = [];
  const created: Label[] = [];
  for (const name of names) {
    const lower = name.toLowerCase();
    const found = [...existing, ...created].find(
      (label) => label.name.toLowerCase() === lower,
    );
    if (found !== undefined) {
      if (!canonical.includes(found.name)) {
        canonical.push(found.name);
      }
      continue;
    }
    const label: Label = {
      ...base(context),
      name,
      color: "slate",
      order: keyAfterLast([...existing, ...created]),
      favorite: false,
    };
    created.push(label);
    canonical.push(name);
    commands.push({
      id: context.newId(),
      type: "put",
      target: { kind: "label", value: label },
    });
  }
  return { commands, names: canonical };
}

/**
 * The project a line names, else the view's project, else the Inbox.
 * @param atHand - The one meant when several have the name; the view's project unless given.
 */
export function projectIdFor(
  state: WorkspaceState,
  name: string | null,
  fallback: string | null,
  atHand: string | null = fallback,
): string {
  const named = name === null ? undefined : projectNamed(state, name, atHand);
  return named?.id ?? fallback ?? inboxOf(state)?.id ?? "";
}

/** The project and section a draft names, falling back to the defaults and then the Inbox. */
function destination(
  context: ActionContext,
  draft: TaskDraft,
  defaults: AddDefaults,
  placement: Placement,
): { projectId: string; sectionId: string | null } {
  const projectId = projectIdFor(
    context.state,
    draft.projectName,
    defaults.projectId,
  );
  if (draft.sectionName !== null) {
    return {
      projectId,
      sectionId:
        sectionNamed(
          context.state,
          projectId,
          draft.sectionName,
          defaults.sectionId,
        )?.id ?? null,
    };
  }
  return {
    projectId,
    sectionId:
      projectId === defaults.projectId
        ? (placement.sectionId ?? defaults.sectionId)
        : null,
  };
}

/** The due date for a new task: the line's, or else the view's. */
function dueFor(
  context: ActionContext,
  draft: TaskDraft,
  defaults: AddDefaults,
): Due | null {
  if (draft.due !== null || defaults.due === null) {
    return draft.due;
  }
  if (defaults.due !== "today") {
    return defaults.due;
  }
  return {
    date: formatIsoDate(localDate(context.state, context.now)),
    time: null,
    recurrence: null,
    text: "today",
  };
}

/** Commands adding a task from a parsed line. */
export function addTask(
  context: ActionContext,
  draft: TaskDraft,
  defaults: AddDefaults,
  placement: Placement = {},
): Command[] {
  const labels = ensureLabels(context, [...draft.labels, ...defaults.labels]);
  const parentKey = placement.parentId ?? null;
  const parent =
    parentKey === null ? undefined : context.state.task.get(parentKey);
  const where =
    parent === undefined
      ? destination(context, draft, defaults, placement)
      : { projectId: parent.projectId, sectionId: parent.sectionId };
  const parentId = parent?.id ?? null;
  const siblings = live(context.state.task).filter(
    (task) =>
      task.projectId === where.projectId &&
      task.parentId === parentId &&
      task.sectionId === where.sectionId,
  );
  const task: Task = {
    ...base(context),
    title: draft.title,
    description: placement.description ?? "",
    projectId: where.projectId,
    sectionId: where.sectionId,
    parentId,
    order: keyAfterLast(siblings),
    priority: draft.priority ?? 4,
    labels: labels.names,
    assigneeId: assigneeIn(context.state, where.projectId, draft.assigneeName),
    due: dueFor(context, draft, withoutDateForSubtask(defaults, parent)),
    deadline: draft.deadline,
    durationMinutes: draft.durationMinutes,
    reminders: draft.reminders,
    uncompletable: draft.uncompletable,
    completedAt: null,
    completionCount: 0,
    collapsed: false,
  };
  return [
    ...labels.commands,
    { id: context.newId(), type: "put", target: { kind: "task", value: task } },
  ];
}

/** Sub-tasks do not inherit the view's date default. */
function withoutDateForSubtask(
  defaults: AddDefaults,
  parent: Task | undefined,
): AddDefaults {
  return parent === undefined ? defaults : { ...defaults, due: null };
}

/** All descendants of a task. */
function descendantsOf(state: WorkspaceState, taskId: string): Task[] {
  const children = [...state.task.values()].filter(
    (task) => task.parentId === taskId,
  );
  return children.flatMap((child) => [
    child,
    ...descendantsOf(state, child.id),
  ]);
}

/** Fields of a task to change. */
type TaskChanges = Extract<UpdateTarget, { kind: "task" }>["changes"];

/** What a whole task line says about a task, and commands for labels that are new. */
function lineChanges(
  context: ActionContext,
  task: Task,
  draft: TaskDraft,
): { readonly changes: TaskChanges; readonly commands: readonly Command[] } {
  const labels = ensureLabels(context, draft.labels);
  const named =
    draft.projectName === null
      ? inboxOf(context.state)
      : projectNamed(context.state, draft.projectName, task.projectId);
  const projectId = named?.id ?? task.projectId;
  const sectionId =
    draft.sectionName === null
      ? null
      : (sectionNamed(
          context.state,
          projectId,
          draft.sectionName,
          task.sectionId,
        )?.id ?? null);
  return {
    commands: labels.commands,
    changes: {
      title: draft.title,
      priority: draft.priority ?? 4,
      projectId,
      sectionId,
      parentId: projectId === task.projectId ? task.parentId : null,
      labels: labels.names,
      assigneeId: assigneeIn(context.state, projectId, draft.assigneeName),
      due: draft.due,
      deadline: draft.deadline,
      durationMinutes: draft.durationMinutes,
      reminders: draft.reminders,
      uncompletable: draft.uncompletable,
    },
  };
}

/** What only makes sense together: a section, a parent, and a person belong to a project. */
const PLACE: readonly (keyof TaskChanges)[] = [
  "projectId",
  "sectionId",
  "parentId",
  "assigneeId",
];

/**
 * Commands applying an edited task line to a task (P8). Given the line as it was shown, only
 * what was edited is written, so what changed elsewhere meanwhile stays.
 */
export function editTaskLine(
  context: ActionContext,
  task: Task,
  draft: TaskDraft,
  shown: TaskDraft | null = null,
): Command[] {
  const edited = lineChanges(context, task, draft);
  const before =
    shown === null ? null : lineChanges(context, task, shown).changes;
  const differs = (name: keyof TaskChanges): boolean =>
    before === null ||
    JSON.stringify(edited.changes[name]) !== JSON.stringify(before[name]);
  const moved = differs("projectId") || differs("sectionId");
  const changes = Object.fromEntries(
    Object.entries(edited.changes).filter(([name]) => {
      const field = name as keyof TaskChanges;
      return differs(field) || (moved && PLACE.includes(field));
    }),
  );
  return Object.keys(changes).length === 0
    ? []
    : [
        ...edited.commands,
        updateCommand(context, { kind: "task", id: task.id, changes }),
      ];
}

/** An `update` command. */
export function updateCommand(
  context: ActionContext,
  target: UpdateTarget,
): Command {
  return {
    id: context.newId(),
    type: "update",
    at: context.now.toISOString(),
    target,
  };
}

/** Commands changing some fields of a task. */
export function updateTask(
  context: ActionContext,
  task: Task,
  changes: Extract<UpdateTarget, { kind: "task" }>["changes"],
): Command[] {
  return [updateCommand(context, { kind: "task", id: task.id, changes })];
}

/** Commands setting a task's priority. */
export function setPriority(
  context: ActionContext,
  task: Task,
  priority: Priority,
): Command[] {
  return updateTask(context, task, { priority });
}

/** Commands completing a task, or reopening a completed one. */
export function toggleComplete(context: ActionContext, task: Task): Command[] {
  const at = context.now.toISOString();
  if (task.completedAt !== null) {
    return [{ id: context.newId(), type: "uncomplete", at, taskId: task.id }];
  }
  const occurrence = occurrenceOf(task);
  return [
    {
      id: context.newId(),
      type: "complete",
      at,
      taskId: task.id,
      today: formatIsoDate(localDate(context.state, context.now)),
      ...(occurrence === null ? {} : { occurrence }),
    },
  ];
}

/** Commands moving an entity to the trash. */
export function trash(
  context: ActionContext,
  kind: Exclude<EntityKind, "member">,
  entityId: string,
): Command[] {
  return [
    {
      id: context.newId(),
      type: "delete",
      at: context.now.toISOString(),
      kind,
      entityId,
    },
  ];
}

/** Commands bringing an entity back from the trash. */
export function restore(
  context: ActionContext,
  kind: Exclude<EntityKind, "member">,
  entityId: string,
): Command[] {
  return [
    {
      id: context.newId(),
      type: "restore",
      at: context.now.toISOString(),
      kind,
      entityId,
    },
  ];
}

/** Commands creating a project at the end of its siblings, or of a team's projects. */
export function addProject(
  context: ActionContext,
  name: string,
  parentId: string | null,
  teamId: string | null = null,
): Command[] {
  const siblings = live(context.state.project).filter(
    (project) =>
      project.parentId === parentId &&
      (project.teamId ?? null) === teamId &&
      !project.isInbox,
  );
  const project: Project = {
    ...base(context),
    name,
    description: "",
    color: "slate",
    parentId,
    order: keyAfterLast(siblings),
    isInbox: false,
    favorite: false,
    archivedAt: null,
    collapsed: false,
    ...(teamId === null ? {} : { teamId }),
  };
  return [
    {
      id: context.newId(),
      type: "put",
      target: { kind: "project", value: project },
    },
  ];
}

/** Commands creating a section at the end of a project. */
export function addSection(
  context: ActionContext,
  projectId: string,
  name: string,
): Command[] {
  const siblings = live(context.state.section).filter(
    (section) => section.projectId === projectId,
  );
  const section: Section = {
    ...base(context),
    projectId,
    name,
    order: keyAfterLast(siblings),
    archivedAt: null,
    collapsed: false,
  };
  return [
    {
      id: context.newId(),
      type: "put",
      target: { kind: "section", value: section },
    },
  ];
}

/** Commands saving a query as a view. */
export function addView(
  context: ActionContext,
  name: string,
  query: string,
): Command[] {
  const view: SavedView = {
    ...base(context),
    name,
    query,
    color: "slate",
    order: keyAfterLast(live(context.state.view)),
    favorite: false,
  };
  return [
    { id: context.newId(), type: "put", target: { kind: "view", value: view } },
  ];
}

/** Commands creating a label. */
export function addLabel(context: ActionContext, name: string): Command[] {
  return ensureLabels(context, [name]).commands;
}

/** Commands renaming a project, section, view, team, or folder. */
export function rename(
  context: ActionContext,
  kind: "project" | "section" | "view" | "team" | "folder" | "template",
  id: string,
  name: string,
): Command[] {
  return [updateCommand(context, { kind, id, changes: { name } })];
}

/** Commands writing what a project is about. */
export function describeProject(
  context: ActionContext,
  id: string,
  description: string,
): Command[] {
  return [
    updateCommand(context, { kind: "project", id, changes: { description } }),
  ];
}

/** The key between a task and its next sibling, so a copy lands right below it. */
function keyAfter(state: WorkspaceState, task: Task): string {
  const next = [...state.task.values()]
    .filter(
      (other) =>
        other.deletedAt === null &&
        other.projectId === task.projectId &&
        other.sectionId === task.sectionId &&
        other.parentId === task.parentId &&
        compareKeys(other.order, task.order) > 0,
    )
    .sort((a, b) => compareKeys(a.order, b.order))[0];
  return keyBetween(task.order, next?.order ?? null);
}

/** Commands copying an open task and its live sub-tasks right below it. */
export function duplicateTask(context: ActionContext, task: Task): Command[] {
  const ids = new Map<string, string>();
  const copy = (source: Task, order: string): Task => {
    const fresh = base(context);
    ids.set(source.id, fresh.id);
    return {
      ...source,
      ...fresh,
      order,
      parentId:
        source.parentId === null
          ? null
          : (ids.get(source.parentId) ?? source.parentId),
      completedAt: null,
      completionCount: 0,
    };
  };
  const tasks = [
    copy(task, keyAfter(context.state, task)),
    ...descendantsOf(context.state, task.id)
      .filter((child) => child.deletedAt === null)
      .map((child) => copy(child, child.order)),
  ];
  return tasks.map((value) => ({
    id: context.newId(),
    type: "put",
    target: { kind: "task", value },
  }));
}

/** Commands marking a project, label, or saved view as a favorite, or not. */
export function toggleFavorite(
  context: ActionContext,
  kind: "project" | "label" | "view",
  id: string,
): Command[] {
  const favorite = context.state[kind].get(id)?.favorite ?? false;
  return [
    updateCommand(context, { kind, id, changes: { favorite: !favorite } }),
  ];
}

/** Commands archiving a project, which hides it and its tasks, or bringing it back. */
export function setArchived(
  context: ActionContext,
  projectId: string,
  archived: boolean,
): Command[] {
  return [
    updateCommand(context, {
      kind: "project",
      id: projectId,
      changes: { archivedAt: archived ? context.now.toISOString() : null },
    }),
  ];
}
