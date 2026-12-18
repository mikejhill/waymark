/** @file Every operation of the public API in one table, which both the routes and the document are made from. */

import { z } from "zod";

import { HttpError } from "../shared/errors.js";
import type { ApiService } from "./api-service.js";
import {
  commentChanges,
  commentFilter,
  commentOutput,
  labelOutput,
  newComment,
  newLabel,
  newProject,
  newSection,
  newTask,
  pageFilter,
  projectChanges,
  projectOutput,
  sectionChanges,
  sectionFilter,
  sectionOutput,
  taskChanges,
  taskFilter,
  taskOutput,
  userOutput,
} from "./schemas.js";

/** One request, with what it sent still to be checked. */
export interface Call {
  readonly api: ApiService;
  readonly userId: string;
  /** The id in the path; empty when the path has none. */
  readonly id: string;
  readonly input: unknown;
}

/** One operation. */
export interface Operation {
  readonly method: "get" | "post" | "patch" | "delete";
  readonly path: string;
  readonly name: string;
  readonly summary: string;
  /** What the query string of a `get`, or the body of the rest, holds. */
  readonly input: z.ZodType | null;
  /** What comes back, or null for nothing. */
  readonly output: z.ZodType | null;
  readonly status: 200 | 201 | 204;
  readonly run: (call: Call) => unknown;
}

/**
 * Check what a request sent.
 * @throws HttpError naming the first field that is wrong.
 */
function checked<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const parsed = schema.safeParse(input);
  if (parsed.success) {
    return parsed.data;
  }
  const issue = parsed.error.issues[0];
  const where = issue?.path.join(".") ?? "";
  const what = issue?.message ?? "Not valid";
  throw new HttpError(
    400,
    "badRequest",
    where === "" ? what : `${where}: ${what}`,
  );
}

/** An operation whose input is checked before it runs. */
function taking<T extends z.ZodType>(
  input: T,
  run: (call: Call, input: z.output<T>) => unknown,
): Pick<Operation, "input" | "run"> {
  return { input, run: (call) => run(call, checked(input, call.input)) };
}

/** A page of a list. */
function pageOf(item: z.ZodType): z.ZodType {
  return z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
  });
}

/** The operation that moves one kind of thing to the trash. */
function removal(
  kind: "task" | "project" | "section" | "label" | "comment",
): Operation {
  return {
    method: "delete",
    path: `/${kind}s/:id`,
    name: `delete${kind.charAt(0).toUpperCase()}${kind.slice(1)}`,
    summary: `Move a ${kind} to the trash, where it stays for 30 days`,
    input: null,
    output: null,
    status: 204,
    run: ({ api, userId, id }) => {
      api.remove(userId, kind, id);
    },
  };
}

/** Every operation. */
export const OPERATIONS: readonly Operation[] = [
  {
    method: "get",
    path: "/user",
    name: "getUser",
    summary: "Show whose token this is",
    input: null,
    output: userOutput,
    status: 200,
    run: ({ api, userId }) => api.user(userId),
  },
  {
    method: "get",
    path: "/tasks",
    name: "listTasks",
    summary: "List tasks, oldest first",
    ...taking(taskFilter, ({ api, userId }, filter) =>
      api.tasks(userId, filter),
    ),
    output: pageOf(taskOutput),
    status: 200,
  },
  {
    method: "post",
    path: "/tasks",
    name: "addTask",
    summary: "Add a task from a task line, or from fields",
    ...taking(newTask, ({ api, userId }, task) => api.addTask(userId, task)),
    output: taskOutput,
    status: 201,
  },
  {
    method: "get",
    path: "/tasks/:id",
    name: "getTask",
    summary: "Show a task",
    input: null,
    output: taskOutput,
    status: 200,
    run: ({ api, userId, id }) => api.task(userId, id),
  },
  {
    method: "patch",
    path: "/tasks/:id",
    name: "editTask",
    summary: "Change or move a task; fields left out stay as they are",
    ...taking(taskChanges, ({ api, userId, id }, changes) =>
      api.editTask(userId, id, changes),
    ),
    output: taskOutput,
    status: 200,
  },
  {
    method: "post",
    path: "/tasks/:id/complete",
    name: "completeTask",
    summary: "Complete a task; a repeating one moves to its next date",
    input: null,
    output: taskOutput,
    status: 200,
    run: ({ api, userId, id }) => api.setCompleted(userId, id, true),
  },
  {
    method: "post",
    path: "/tasks/:id/reopen",
    name: "reopenTask",
    summary: "Reopen a completed task",
    input: null,
    output: taskOutput,
    status: 200,
    run: ({ api, userId, id }) => api.setCompleted(userId, id, false),
  },
  removal("task"),
  {
    method: "get",
    path: "/projects",
    name: "listProjects",
    summary: "List projects, oldest first",
    ...taking(pageFilter, ({ api, userId }, filter) =>
      api.projects(userId, filter),
    ),
    output: pageOf(projectOutput),
    status: 200,
  },
  {
    method: "post",
    path: "/projects",
    name: "addProject",
    summary: "Add a project",
    ...taking(newProject, ({ api, userId }, project) =>
      api.addProject(userId, project),
    ),
    output: projectOutput,
    status: 201,
  },
  {
    method: "get",
    path: "/projects/:id",
    name: "getProject",
    summary: "Show a project",
    input: null,
    output: projectOutput,
    status: 200,
    run: ({ api, userId, id }) => api.project(userId, id),
  },
  {
    method: "patch",
    path: "/projects/:id",
    name: "editProject",
    summary: "Change, archive, or bring back a project",
    ...taking(projectChanges, ({ api, userId, id }, changes) =>
      api.editProject(userId, id, changes),
    ),
    output: projectOutput,
    status: 200,
  },
  removal("project"),
  {
    method: "get",
    path: "/sections",
    name: "listSections",
    summary: "List sections, oldest first",
    ...taking(sectionFilter, ({ api, userId }, filter) =>
      api.sections(userId, filter),
    ),
    output: pageOf(sectionOutput),
    status: 200,
  },
  {
    method: "post",
    path: "/sections",
    name: "addSection",
    summary: "Add a section to a project",
    ...taking(newSection, ({ api, userId }, { projectId, name }) =>
      api.addSection(userId, projectId, name),
    ),
    output: sectionOutput,
    status: 201,
  },
  {
    method: "patch",
    path: "/sections/:id",
    name: "editSection",
    summary: "Rename a section",
    ...taking(sectionChanges, ({ api, userId, id }, { name }) =>
      api.renameSection(userId, id, name),
    ),
    output: sectionOutput,
    status: 200,
  },
  removal("section"),
  {
    method: "get",
    path: "/labels",
    name: "listLabels",
    summary: "List labels, oldest first",
    ...taking(pageFilter, ({ api, userId }, filter) =>
      api.labels(userId, filter),
    ),
    output: pageOf(labelOutput),
    status: 200,
  },
  {
    method: "post",
    path: "/labels",
    name: "addLabel",
    summary: "Add a label, or get the one that already has the name",
    ...taking(newLabel, ({ api, userId }, { name }) =>
      api.addLabel(userId, name),
    ),
    output: labelOutput,
    status: 201,
  },
  removal("label"),
  {
    method: "get",
    path: "/comments",
    name: "listComments",
    summary: "List comments, oldest first",
    ...taking(commentFilter, ({ api, userId }, filter) =>
      api.comments(userId, filter),
    ),
    output: pageOf(commentOutput),
    status: 200,
  },
  {
    method: "post",
    path: "/comments",
    name: "addComment",
    summary: "Add a comment to a task or a project",
    ...taking(newComment, ({ api, userId }, comment) =>
      api.addComment(userId, comment),
    ),
    output: commentOutput,
    status: 201,
  },
  {
    method: "patch",
    path: "/comments/:id",
    name: "editComment",
    summary: "Change a comment you wrote",
    ...taking(commentChanges, ({ api, userId, id }, { body }) =>
      api.editComment(userId, id, body),
    ),
    output: commentOutput,
    status: 200,
  },
  removal("comment"),
];
