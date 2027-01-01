/** @file Every operation of the public API in one table, which both the routes and the document are made from. */

import { z } from "zod";

import { HttpError } from "../shared/errors.ts";
import type { TokenScope } from "../tokens/index.ts";
import type { ApiService } from "./api-service.ts";
import { FileAnswer } from "./file-api.ts";
import { ApiSchemas } from "./schemas.ts";

/** One request, with what it sent still to be checked. */
interface Call {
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
  /** What a token has to be allowed for it, or null when any will do. */
  readonly scope: TokenScope | null;
  /** What the query string of a `get`, or the body of the rest, holds. */
  readonly input: z.ZodType | null;
  /** Whether the body is a form, as it is for a file, rather than JSON. */
  readonly isForm?: true;
  /** What comes back: JSON of this shape, a file, or null for nothing. */
  readonly output: z.ZodType | typeof FileAnswer | null;
  readonly status: 200 | 201 | 204;
  /** Does it; what it answers is thrown away with status 204. */
  readonly run: (call: Call) => object | undefined | Promise<object>;
}

/** Makes operations that check what they are sent. */
class Taking {
  /** An operation whose input is checked before it runs. */
  static with<T extends z.ZodType>(
    input: T,
    run: (
      call: Call,
      input: z.output<T>,
    ) => object | undefined | Promise<object>,
  ): Pick<Operation, "input" | "run"> {
    return {
      input,
      run: (call): ReturnType<typeof run> =>
        run(call, Taking.#checked(input, call.input)),
    };
  }

  /** A page of a list. */
  static pageOf(item: z.ZodType): z.ZodType {
    return z.object({
      items: z.array(item),
      nextCursor: z.string().nullable(),
    });
  }

  /** The operation that moves one kind of thing to the trash. */
  static removal(
    kind: "task" | "project" | "section" | "label" | "comment",
  ): Operation {
    return {
      method: "delete",
      path: `/${kind}s/:id`,
      name: `delete${kind.charAt(0).toUpperCase()}${kind.slice(1)}`,
      summary: `Move a ${kind} to the trash, where it stays for 30 days`,
      scope: "delete",
      input: null,
      output: null,
      status: 204,
      run: ({ api, userId, id }) => {
        api.remove(userId, kind, id);
      },
    };
  }

  /**
   * Check what a request sent.
   * @throws HttpError naming the first field that is wrong.
   */
  static #checked<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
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
}

/** What other programs can do. */
export class Operations {
  /**
   * Whether an operation that changes something says only what it changed, with status 202:
   * it does to a token that may not read the same.
   * @param scopes - What the token may do; left out, whether that can be for any token.
   */
  static answersIdOnly(
    { scope, output }: Pick<Operation, "scope" | "output">,
    scopes: ReadonlySet<string> = new Set(),
  ): boolean {
    return (
      output !== null &&
      scope?.endsWith(":write") === true &&
      !scopes.has(scope.replace(":write", ":read"))
    );
  }

  /** Every operation. */
  static readonly all: readonly Operation[] = [
    {
      method: "get",
      path: "/user",
      name: "getUser",
      summary: "Show whose token this is",
      scope: null,
      input: null,
      output: ApiSchemas.userOutput,
      status: 200,
      run: ({ api, userId }) => api.user(userId),
    },
    {
      method: "get",
      path: "/tasks",
      name: "listTasks",
      summary: "List tasks, oldest first",
      scope: "tasks:read",
      ...Taking.with(ApiSchemas.taskFilter, ({ api, userId }, filter) =>
        api.tasks.list(userId, filter),
      ),
      output: Taking.pageOf(ApiSchemas.taskOutput),
      status: 200,
    },
    {
      method: "post",
      path: "/tasks",
      name: "addTask",
      summary: "Add a task from a task line, or from fields",
      scope: "tasks:write",
      ...Taking.with(ApiSchemas.newTask, ({ api, userId }, task) =>
        api.tasks.add(userId, task),
      ),
      output: ApiSchemas.taskOutput,
      status: 201,
    },
    {
      method: "get",
      path: "/tasks/:id",
      name: "getTask",
      summary: "Show a task",
      scope: "tasks:read",
      input: null,
      output: ApiSchemas.taskOutput,
      status: 200,
      run: ({ api, userId, id }) => api.tasks.get(userId, id),
    },
    {
      method: "patch",
      path: "/tasks/:id",
      name: "editTask",
      summary: "Change or move a task; fields left out stay as they are",
      scope: "tasks:write",
      ...Taking.with(ApiSchemas.taskChanges, ({ api, userId, id }, changes) =>
        api.tasks.edit(userId, id, changes),
      ),
      output: ApiSchemas.taskOutput,
      status: 200,
    },
    {
      method: "post",
      path: "/tasks/:id/complete",
      name: "completeTask",
      summary: "Complete a task; a repeating one moves to its next date",
      scope: "tasks:write",
      ...Taking.with(ApiSchemas.completion, ({ api, userId, id }, completion) =>
        api.tasks.complete(userId, id, completion?.on),
      ),
      output: ApiSchemas.taskOutput,
      status: 200,
    },
    {
      method: "post",
      path: "/tasks/:id/completions",
      name: "recordCompletions",
      summary:
        "Record when a task was done in the past; only its history and the count in Progress change",
      scope: "tasks:write",
      ...Taking.with(
        ApiSchemas.pastCompletions,
        ({ api, userId, id }, { completions }) =>
          api.recordPast(userId, id, completions),
      ),
      output: ApiSchemas.pastOutput,
      status: 200,
    },
    {
      method: "post",
      path: "/tasks/:id/reopen",
      name: "reopenTask",
      summary: "Reopen a completed task",
      scope: "tasks:write",
      input: null,
      output: ApiSchemas.taskOutput,
      status: 200,
      run: ({ api, userId, id }) => api.tasks.reopen(userId, id),
    },
    Taking.removal("task"),
    {
      method: "get",
      path: "/projects",
      name: "listProjects",
      summary:
        "List projects, oldest first, each with its number of open tasks (sub-tasks not counted)",
      scope: "projects:read",
      ...Taking.with(ApiSchemas.pageFilter, ({ api, userId }, filter) =>
        api.projects.list(userId, filter),
      ),
      output: Taking.pageOf(ApiSchemas.projectOutput),
      status: 200,
    },
    {
      method: "post",
      path: "/projects",
      name: "addProject",
      summary: "Add a project",
      scope: "projects:write",
      ...Taking.with(ApiSchemas.newProject, ({ api, userId }, project) =>
        api.projects.add(userId, project),
      ),
      output: ApiSchemas.projectOutput,
      status: 201,
    },
    {
      method: "get",
      path: "/projects/:id",
      name: "getProject",
      summary: "Show a project",
      scope: "projects:read",
      input: null,
      output: ApiSchemas.projectOutput,
      status: 200,
      run: ({ api, userId, id }) => api.projects.get(userId, id),
    },
    {
      method: "patch",
      path: "/projects/:id",
      name: "editProject",
      summary: "Change, archive, or bring back a project",
      scope: "projects:write",
      ...Taking.with(
        ApiSchemas.projectChanges,
        ({ api, userId, id }, changes) =>
          api.projects.edit(userId, id, changes),
      ),
      output: ApiSchemas.projectOutput,
      status: 200,
    },
    Taking.removal("project"),
    {
      method: "get",
      path: "/sections",
      name: "listSections",
      summary: "List sections, oldest first",
      scope: "projects:read",
      ...Taking.with(ApiSchemas.sectionFilter, ({ api, userId }, filter) =>
        api.sections.list(userId, filter),
      ),
      output: Taking.pageOf(ApiSchemas.sectionOutput),
      status: 200,
    },
    {
      method: "post",
      path: "/sections",
      name: "addSection",
      summary: "Add a section to a project",
      scope: "projects:write",
      ...Taking.with(
        ApiSchemas.newSection,
        ({ api, userId }, { projectId, name }) =>
          api.sections.add(userId, projectId, name),
      ),
      output: ApiSchemas.sectionOutput,
      status: 201,
    },
    {
      method: "patch",
      path: "/sections/:id",
      name: "editSection",
      summary: "Rename a section",
      scope: "projects:write",
      ...Taking.with(
        ApiSchemas.sectionChanges,
        ({ api, userId, id }, { name }) =>
          api.sections.rename(userId, id, name),
      ),
      output: ApiSchemas.sectionOutput,
      status: 200,
    },
    Taking.removal("section"),
    {
      method: "get",
      path: "/labels",
      name: "listLabels",
      summary: "List labels, oldest first",
      scope: "projects:read",
      ...Taking.with(ApiSchemas.pageFilter, ({ api, userId }, filter) =>
        api.labels.list(userId, filter),
      ),
      output: Taking.pageOf(ApiSchemas.labelOutput),
      status: 200,
    },
    {
      method: "post",
      path: "/labels",
      name: "addLabel",
      summary: "Add a label, or get the one that already has the name",
      scope: "projects:write",
      ...Taking.with(ApiSchemas.newLabel, ({ api, userId }, { name }) =>
        api.labels.add(userId, name),
      ),
      output: ApiSchemas.labelOutput,
      status: 201,
    },
    Taking.removal("label"),
    {
      method: "get",
      path: "/comments",
      name: "listComments",
      summary:
        "List comments, oldest first: every one you can see, or those of one task or project",
      scope: "tasks:read",
      ...Taking.with(ApiSchemas.commentFilter, ({ api, userId }, filter) =>
        api.comments.list(userId, filter),
      ),
      output: Taking.pageOf(ApiSchemas.commentOutput),
      status: 200,
    },
    {
      method: "post",
      path: "/comments",
      name: "addComment",
      summary: "Add a comment, with or without files, to a task or a project",
      scope: "tasks:write",
      ...Taking.with(ApiSchemas.newComment, ({ api, userId }, comment) =>
        api.comments.add(userId, comment),
      ),
      output: ApiSchemas.commentOutput,
      status: 201,
    },
    {
      method: "patch",
      path: "/comments/:id",
      name: "editComment",
      summary: "Change a comment you wrote",
      scope: "tasks:write",
      ...Taking.with(
        ApiSchemas.commentChanges,
        ({ api, userId, id }, { body }) => api.comments.edit(userId, id, body),
      ),
      output: ApiSchemas.commentOutput,
      status: 200,
    },
    Taking.removal("comment"),
    {
      method: "post",
      path: "/files",
      name: "addFile",
      summary:
        "Add a file; then attach it with its id to a new comment, or it is removed after a day",
      scope: "tasks:write",
      ...Taking.with(ApiSchemas.newFile, async ({ api, userId }, { file }) =>
        api.files.add(userId, file),
      ),
      isForm: true,
      output: ApiSchemas.attachmentOutput,
      status: 201,
    },
    {
      method: "get",
      path: "/files/:id",
      name: "getFile",
      summary: "Get a file attached to a comment, such as an image",
      scope: "tasks:read",
      input: null,
      output: FileAnswer,
      status: 200,
      run: async ({ api, userId, id }) => api.files.get(userId, id),
    },
  ];
}
