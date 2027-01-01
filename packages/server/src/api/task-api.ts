/** @file Tasks, as the API offers them. */

import {
  QueryError,
  QueryMatcher,
  QueryParser,
  TaskLineParser,
  type Task,
  type TaskDraft,
} from "@waymark/core";
import {
  EntityActions,
  LabelNames,
  Lookup,
  Placing,
  Planner,
  ReadingContexts,
  TaskActions,
  TaskLineActions,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";
import type { z } from "zod";

import { HttpError } from "../shared/errors.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import type { Edits } from "./edits.ts";
import { Finder } from "./finder.ts";
import { Pages } from "./pages.ts";
import type { ApiSchemas, Page } from "./schemas.ts";
import { TaskInput, type When } from "./task-input.ts";
import { ApiViews } from "./views.ts";

/** Lists, adds, and changes tasks. */
export class TaskApi {
  readonly #workspace: WorkspaceService;
  readonly #edits: Edits;

  constructor(workspace: WorkspaceService, edits: Edits) {
    this.#workspace = workspace;
    this.#edits = edits;
  }

  /** Tasks that match a filter. */
  list(
    userId: string,
    filter: z.output<typeof ApiSchemas.taskFilter>,
  ): Page<object> {
    const state = this.#workspace.state(userId);
    const { projectId, sectionId, status, query } = filter;
    const matching = query === undefined ? null : this.#matcher(state, query);
    const tasks = Lookup.live(state.task).filter(
      (task) =>
        (status === "all" ||
          (status === "open"
            ? new Planner(state).isActive(task)
            : task.completedAt !== null)) &&
        (projectId === undefined || task.projectId === projectId) &&
        (sectionId === undefined || task.sectionId === sectionId) &&
        (matching === null || matching(task)),
    );
    const views = new ApiViews(state);
    return Pages.of(tasks, filter, (task) => views.task(task));
  }

  /** A test for tasks that match a query. */
  #matcher(state: WorkspaceState, query: string): (task: Task) => boolean {
    const { now } = this.#edits.context(state);
    try {
      const lists = QueryParser.parse(
        query,
        new ReadingContexts(state).forLine(now, [], null),
      );
      const context = new ReadingContexts(state).forQuery(now);
      return (task) =>
        lists.some((list) => QueryMatcher.matches(task, list, context));
    } catch (error: unknown) {
      throw error instanceof QueryError
        ? new HttpError(
            400,
            "badRequest",
            `query, at character ${String(error.position + 1)}: ${error.message}`,
          )
        : error;
    }
  }

  /** One task as the API sends it. */
  static #shown(
    state: WorkspaceState,
    id: string,
  ): ReturnType<ApiViews["task"]> {
    return new ApiViews(state).task(new Finder(state).find("task", id));
  }

  /** One task. */
  get(userId: string, id: string): object {
    return TaskApi.#shown(this.#workspace.state(userId), id);
  }

  /** Read a task line as the app does. */
  static #draft(
    { state, now }: ActionContext,
    line: string,
    projectId: string | null,
  ): TaskDraft {
    return TaskLineParser.parse(
      line,
      new ReadingContexts(state).forLine(now, [], projectId),
    );
  }

  /** Read a date in words; nothing when none was sent. */
  static #when(
    context: ActionContext,
    phrase: string | null | undefined,
  ): When {
    if (phrase === undefined) {
      return {};
    }
    if (phrase === null) {
      return { due: null };
    }
    const { due, title, durationMinutes } = TaskApi.#draft(
      context,
      `Task ${phrase}`,
      null,
    );
    if (due === null || title !== "Task") {
      throw new HttpError(
        400,
        "badRequest",
        `due: "${phrase}" is not a date; try tomorrow 9am, 2027-03-01, or every monday`,
      );
    }
    return durationMinutes === null ? { due } : { due, durationMinutes };
  }

  /** Add a task from a line or from fields; fields win over the line. */
  add(
    userId: string,
    input: z.output<typeof ApiSchemas.newTask>,
  ): ReturnType<ApiViews["task"]> {
    const { line, title, assigneeId } = input;
    const task = this.#edits.create(userId, "task", (context) => {
      const place = new TaskInput(context.state).placeFor(input);
      const written =
        line === undefined
          ? TaskInput.plainDraft(title ?? "")
          : TaskApi.#draft(context, line, place.projectId);
      const draft = TaskInput.merged(
        written,
        input,
        TaskApi.#when(context, input.due),
      );
      const commands = new TaskLineActions(context).add(
        {
          ...draft,
          // Where it goes was sent as ids, so a name in the line does not move it.
          projectName: place.projectId === null ? draft.projectName : null,
          sectionName: place.sectionId === null ? draft.sectionName : null,
        },
        { ...place, due: null, labels: [] },
        {
          parentId: input.parentId ?? null,
          description: input.description ?? "",
        },
      );
      return assigneeId === undefined
        ? commands
        : commands.map((command) => TaskInput.assignedTo(command, assigneeId));
    });
    return TaskApi.#shown(this.#workspace.state(userId), task.id);
  }

  /** Change some fields of a task, and move it when its place is among them. */
  edit(
    userId: string,
    id: string,
    input: z.output<typeof ApiSchemas.taskChanges>,
  ): object {
    const state = this.#edits.act(userId, (context) => {
      const task = new Finder(context.state).find("task", id);
      const { projectId, sectionId, parentId } = input;
      const { title, description, priority } = input;
      const { deadline, durationMinutes, assigneeId } = input;
      const named = new LabelNames(context).ensure(
        input.labels ?? input.addLabels ?? [],
      );
      const labels = TaskInput.labelsAfter(task, input, named.names);
      const changes = {
        ...TaskApi.#when(context, input.due),
        ...TaskInput.sent({
          title,
          description,
          priority,
          deadline,
          durationMinutes,
          assigneeId,
        }),
        ...(labels === undefined ? {} : { labels }),
      };
      const spot = new TaskInput(context.state).spotFor(task, {
        projectId,
        sectionId,
        parentId,
      });
      return [
        ...named.commands,
        ...(spot === null
          ? []
          : new Placing(context).placeAt(task, spot, null)),
        ...(Object.keys(changes).length === 0
          ? []
          : [new EntityActions(context).update({ kind: "task", id, changes })]),
      ];
    });
    return TaskApi.#shown(state, id);
  }

  /** Complete a task, which moves a repeating one to its next date; `on` is the day it was done, if earlier. */
  complete(userId: string, id: string, on?: string): object {
    return this.#change(userId, id, (task, actions) =>
      task.completedAt === null ? actions.complete(task, on) : [],
    );
  }

  /** Reopen a completed task. */
  reopen(userId: string, id: string): object {
    return this.#change(userId, id, (task, actions) =>
      task.completedAt === null ? [] : actions.toggleComplete(task),
    );
  }

  /** Run what one task needs, and show it afterwards. */
  #change(
    userId: string,
    id: string,
    build: (task: Task, actions: TaskActions) => readonly Command[],
  ): object {
    const state = this.#edits.act(userId, (context) =>
      build(
        new Finder(context.state).find("task", id),
        new TaskActions(context),
      ),
    );
    return TaskApi.#shown(state, id);
  }
}
