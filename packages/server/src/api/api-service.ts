/** @file What the public API does: the same actions as the app, for one user at a time. */

import { randomUUID } from "node:crypto";

import {
  QueryMatcher,
  QueryParser,
  TaskLineParser,
  QueryError,
  type Due,
  type Task,
  type TaskDraft,
} from "@waymark/core";
import {
  CommentActions,
  LabelNames,
  ProjectActions,
  TaskActions,
  TaskLineActions,
  CommandError,
  LabelActions,
  WorkspaceStates,
  Planner,
  ReadingContexts,
  Lookup,
  Placing,
  type Spot,
  AccountSettings,
  EntityActions,
  type ActionContext,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";
import type { z } from "zod";

import type { Clock } from "../shared/clock.ts";
import { HttpError } from "../shared/errors.ts";
import type { SqliteStore } from "../store/index.ts";
import type { WorkspaceService } from "../workspace/index.ts";
import {
  commentView,
  labelView,
  projectView,
  sectionView,
  taskView,
  type commentFilter,
  type newComment,
  type newProject,
  type newTask,
  type Page,
  type pageFilter,
  type projectChanges,
  type sectionFilter,
  type taskChanges,
  type taskFilter,
} from "./schemas.ts";

/** The kinds of things the API handles one by one. */
type Kind = "task" | "project" | "section" | "label" | "comment";

/** What a kind is called in messages. */
const NOUNS: Readonly<Record<Kind, string>> = {
  task: "task",
  project: "project",
  section: "section",
  label: "label",
  comment: "comment",
};

/** What a date in words says: the date, and how long when it gives a range. */
interface When {
  readonly due?: Due | null;
  readonly durationMinutes?: number;
}

/** The fields that were sent, with the ones left out removed. */
type Sent<T> = { [K in keyof T]?: Exclude<T[K], undefined> };

/** There is no live thing with this id that the user can see. */
function missing(kind: Kind): HttpError {
  return new HttpError(404, "notFound", `No such ${NOUNS[kind]}`);
}

/** A live entity, or an error the caller can act on. */
function found<K extends Kind>(
  state: WorkspaceState,
  kind: K,
  id: string,
): NonNullable<ReturnType<WorkspaceState[K]["get"]>> {
  const entity = state[kind].get(id);
  if (entity?.deletedAt !== null) {
    throw missing(kind);
  }
  // The map for a kind holds entities of that kind, which the index type loses.
  return entity as NonNullable<ReturnType<WorkspaceState[K]["get"]>>;
}

/** Where an item sorts: oldest first, and by id within one instant. */
function keyOf(item: {
  readonly createdAt: string;
  readonly id: string;
}): string {
  return `${item.createdAt} ${item.id}`;
}

/** One page of items in the order they were made, which does not change while paging. */
function paged<
  T extends { readonly createdAt: string; readonly id: string },
  V,
>(
  items: readonly T[],
  { limit, cursor }: z.output<typeof pageFilter>,
  view: (item: T) => V,
): Page<V> {
  const after =
    cursor === undefined ? "" : Buffer.from(cursor, "base64url").toString();
  const rest = items
    .map((item) => [keyOf(item), item] as const)
    .filter(([key]) => key > after)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const last = rest[limit - 1];
  return {
    items: rest.slice(0, limit).map(([, item]) => view(item)),
    nextCursor:
      last === undefined || rest.length <= limit
        ? null
        : Buffer.from(last[0]).toString("base64url"),
  };
}

/** A draft holding only a title, taken as it is. */
function plainDraft(title: string): TaskDraft {
  return {
    title,
    priority: null,
    projectName: null,
    sectionName: null,
    labels: [],
    assigneeName: null,
    due: null,
    deadline: null,
    durationMinutes: null,
    reminders: [],
    uncompletable: false,
    tokens: [],
  };
}

/** The changes that were sent, without the ones left out. */
function sent<T extends object>(changes: T): Sent<T> {
  return Object.fromEntries(
    Object.entries(changes).filter(([, value]) => value !== undefined),
  ) as Sent<T>;
}

/**
 * The project and section a new task was sent to; null where the line decides.
 * @throws HttpError when one of the ids, or the parent's, names nothing.
 */
function placeFor(
  state: WorkspaceState,
  { projectId, sectionId, parentId }: z.output<typeof newTask>,
): { readonly projectId: string | null; readonly sectionId: string | null } {
  if (typeof parentId === "string") {
    found(state, "task", parentId);
  }
  if (typeof sectionId === "string") {
    const section = found(state, "section", sectionId);
    return { projectId: section.projectId, sectionId };
  }
  if (projectId !== undefined) {
    found(state, "project", projectId);
  }
  return { projectId: projectId ?? null, sectionId: null };
}

/** What was written in the line, with the fields that were sent on top. */
function merged(
  written: TaskDraft,
  input: z.output<typeof newTask>,
  when: When,
): TaskDraft {
  const { priority, labels, deadline, durationMinutes } = input;
  return {
    ...written,
    ...sent({ priority, labels, deadline }),
    ...when,
    ...sent({ durationMinutes }),
  };
}

/** Runs the API's operations. */
export class ApiService {
  readonly #store: SqliteStore;
  readonly #workspace: WorkspaceService;
  readonly #clock: Clock;

  constructor(store: SqliteStore, workspace: WorkspaceService, clock: Clock) {
    this.#store = store;
    this.#workspace = workspace;
    this.#clock = clock;
  }

  /** What builders need, with dates as they are where the user is. */
  #context(state: WorkspaceState): ActionContext {
    return {
      state,
      now: this.#clock.now(),
      newId: randomUUID,
    };
  }

  /** Make changes, all or none; returns the workspace afterwards. */
  #act(
    userId: string,
    build: (context: ActionContext) => readonly Command[],
  ): WorkspaceState {
    try {
      return this.#workspace.act(userId, (state) =>
        build(this.#context(state)),
      );
    } catch (error: unknown) {
      throw error instanceof CommandError
        ? new HttpError(400, "badRequest", error.message)
        : error;
    }
  }

  /** Make changes that create one entity; returns it. */
  #create<K extends Kind>(
    userId: string,
    kind: K,
    build: (context: ActionContext) => readonly Command[],
  ): NonNullable<ReturnType<WorkspaceState[K]["get"]>> {
    let id = "";
    const state = this.#act(userId, (context) => {
      const commands = build(context);
      for (const command of commands) {
        if (command.type === "put" && command.target.kind === kind) {
          id = command.target.value.id;
        }
      }
      return commands;
    });
    return found(state, kind, id);
  }

  /** Move something to the trash, where it stays for 30 days. */
  remove(userId: string, kind: Kind, id: string): void {
    this.#act(userId, (context) => {
      found(context.state, kind, id);
      const label = kind === "label" ? context.state.label.get(id) : undefined;
      return label === undefined
        ? new EntityActions(context).trash(kind, id)
        : new LabelActions(context).delete(label);
    });
  }

  /** Who the token stands for. */
  user(userId: string): object {
    const state = this.#workspace.state(userId);
    return {
      id: userId,
      name: this.#store.findUser({ id: userId })?.name ?? "",
      timeZone: new AccountSettings(state).timeZoneName() ?? "UTC",
      inboxId: WorkspaceStates.inboxOf(state)?.id ?? "",
    };
  }

  // ------------------------------------------------------------ tasks

  /** Tasks that match a filter. */
  tasks(userId: string, filter: z.output<typeof taskFilter>): Page<object> {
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
    return paged(tasks, filter, taskView);
  }

  /** A test for tasks that match a query. */
  #matcher(state: WorkspaceState, query: string): (task: Task) => boolean {
    const { now } = this.#context(state);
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

  /** One task. */
  task(userId: string, id: string): object {
    return taskView(found(this.#workspace.state(userId), "task", id));
  }

  /** Read a task line as the app does. */
  #draft(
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
  #when(context: ActionContext, phrase: string | null | undefined): When {
    if (phrase === undefined) {
      return {};
    }
    if (phrase === null) {
      return { due: null };
    }
    const { due, title, durationMinutes } = this.#draft(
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
  addTask(
    userId: string,
    input: z.output<typeof newTask>,
  ): ReturnType<typeof taskView> {
    const { line, title, assigneeId } = input;
    const task = this.#create(userId, "task", (context) => {
      const place = placeFor(context.state, input);
      const written =
        line === undefined
          ? plainDraft(title ?? "")
          : this.#draft(context, line, place.projectId);
      const draft = merged(written, input, this.#when(context, input.due));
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
        : commands.map((command) => assignedTo(command, assigneeId));
    });
    return taskView(task);
  }

  /** Change some fields of a task, and move it when its place is among them. */
  editTask(
    userId: string,
    id: string,
    input: z.output<typeof taskChanges>,
  ): object {
    const state = this.#act(userId, (context) => {
      const task = found(context.state, "task", id);
      const { due, labels, projectId, sectionId, parentId, ...fields } = input;
      const named = new LabelNames(context).ensure(labels ?? []);
      const changes = {
        ...this.#when(context, due),
        ...sent(fields),
        ...(labels === undefined ? {} : { labels: named.names }),
      };
      const spot = spotFor(context.state, task, {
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
    return taskView(found(state, "task", id));
  }

  /** Complete a task, which moves a repeating one to its next date, or reopen it. */
  setCompleted(userId: string, id: string, completed: boolean): object {
    const state = this.#act(userId, (context) => {
      const task = found(context.state, "task", id);
      return (task.completedAt !== null) === completed
        ? []
        : new TaskActions(context).toggleComplete(task);
    });
    return taskView(found(state, "task", id));
  }

  // ------------------------------------------------------------ projects

  /** Every project, archived ones included. */
  projects(userId: string, filter: z.output<typeof pageFilter>): Page<object> {
    const { project } = this.#workspace.state(userId);
    return paged(Lookup.live(project), filter, projectView);
  }

  /** One project. */
  project(userId: string, id: string): object {
    return projectView(found(this.#workspace.state(userId), "project", id));
  }

  /** Add a project. */
  addProject(userId: string, input: z.output<typeof newProject>): object {
    const { name, parentId, teamId, description, color } = input;
    const project = this.#create(userId, "project", (context) => {
      const parent =
        parentId === undefined
          ? undefined
          : found(context.state, "project", parentId);
      const team = teamId ?? parent?.teamId ?? null;
      const changes = sent({ description, color });
      return new ProjectActions(context)
        .add(name, parent?.id ?? null, team)
        .map((command) =>
          command.type === "put" && command.target.kind === "project"
            ? {
                ...command,
                target: {
                  ...command.target,
                  value: { ...command.target.value, ...changes },
                },
              }
            : command,
        );
    });
    return projectView(project);
  }

  /** Change some fields of a project. */
  editProject(
    userId: string,
    id: string,
    input: z.output<typeof projectChanges>,
  ): object {
    const state = this.#act(userId, (context) => {
      found(context.state, "project", id);
      const { archived, ...fields } = input;
      const changes = sent({
        ...fields,
        archivedAt:
          archived === undefined
            ? undefined
            : archived
              ? context.now.toISOString()
              : null,
      });
      return [
        new EntityActions(context).update({ kind: "project", id, changes }),
      ];
    });
    return projectView(found(state, "project", id));
  }

  // ------------------------------------------------------------ sections

  /** Sections, of one project or all. */
  sections(
    userId: string,
    filter: z.output<typeof sectionFilter>,
  ): Page<object> {
    const { section } = this.#workspace.state(userId);
    return paged(
      Lookup.live(section).filter(
        ({ projectId }) =>
          filter.projectId === undefined || projectId === filter.projectId,
      ),
      filter,
      sectionView,
    );
  }

  /** Add a section at the end of a project. */
  addSection(userId: string, projectId: string, name: string): object {
    const section = this.#create(userId, "section", (context) => {
      found(context.state, "project", projectId);
      return new ProjectActions(context).addSection(projectId, name);
    });
    return sectionView(section);
  }

  /** Rename a section. */
  renameSection(userId: string, id: string, name: string): object {
    const state = this.#act(userId, (context) => {
      found(context.state, "section", id);
      return [
        new EntityActions(context).update({
          kind: "section",
          id,
          changes: { name },
        }),
      ];
    });
    return sectionView(found(state, "section", id));
  }

  // ------------------------------------------------------------ labels

  /** Labels. */
  labels(userId: string, filter: z.output<typeof pageFilter>): Page<object> {
    const { label } = this.#workspace.state(userId);
    return paged(Lookup.live(label), filter, labelView);
  }

  /** Add a label, or return the one that already has the name. */
  addLabel(userId: string, name: string): object {
    const state = this.#act(userId, (context) =>
      new LabelNames(context).add(name),
    );
    const label = Lookup.live(state.label).find(
      (item) => item.name.toLowerCase() === name.toLowerCase(),
    );
    if (label === undefined) {
      throw missing("label");
    }
    return labelView(label);
  }

  // ------------------------------------------------------------ comments

  /** Comments, on one task or project or all. */
  comments(
    userId: string,
    filter: z.output<typeof commentFilter>,
  ): Page<object> {
    const { comment } = this.#workspace.state(userId);
    return paged(
      Lookup.live(comment).filter(
        ({ taskId, projectId }) =>
          (filter.taskId === undefined || taskId === filter.taskId) &&
          (filter.projectId === undefined || projectId === filter.projectId),
      ),
      filter,
      commentView,
    );
  }

  /** Add a comment to a task or a project. */
  addComment(userId: string, input: z.output<typeof newComment>): object {
    const { taskId, projectId, body } = input;
    const comment = this.#create(userId, "comment", (context) => {
      const kind = taskId === undefined ? "project" : "task";
      const { id } = found(context.state, kind, taskId ?? projectId ?? "");
      return new CommentActions(context).add({ kind, id }, body, []);
    });
    return commentView(comment);
  }

  /** Change a comment's text. */
  editComment(userId: string, id: string, body: string): object {
    const state = this.#act(userId, (context) =>
      new CommentActions(context).edit(
        found(context.state, "comment", id),
        body,
      ),
    );
    return commentView(found(state, "comment", id));
  }
}

/** The command with its new task given to someone. */
function assignedTo(command: Command, assigneeId: string | null): Command {
  return command.type === "put" && command.target.kind === "task"
    ? {
        ...command,
        target: {
          ...command.target,
          value: { ...command.target.value, assigneeId },
        },
      }
    : command;
}

/** A place as it was asked for: left out means no change, null means none. */
interface Wanted {
  readonly projectId: string | undefined;
  readonly sectionId: string | null | undefined;
  readonly parentId: string | null | undefined;
}

/** Where a task should move, or null when it stays. The closest place named wins. */
function spotFor(
  state: WorkspaceState,
  task: Task,
  wanted: Wanted,
): Spot | null {
  const { projectId, sectionId, parentId } = wanted;
  if (typeof parentId === "string") {
    const parent = found(state, "task", parentId);
    return {
      projectId: parent.projectId,
      sectionId: parent.sectionId,
      parentId,
    };
  }
  if (typeof sectionId === "string") {
    const section = found(state, "section", sectionId);
    return { projectId: section.projectId, sectionId, parentId: null };
  }
  if (projectId !== undefined && projectId !== task.projectId) {
    found(state, "project", projectId);
    return { projectId, sectionId: null, parentId: null };
  }
  return sectionId === undefined && parentId === undefined
    ? null
    : {
        projectId: task.projectId,
        sectionId: sectionId === null ? null : task.sectionId,
        parentId: null,
      };
}
