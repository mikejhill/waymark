/** @file Resolve what a view shows: its title, its query, and its grouped tasks (P2). */

import {
  BUILTIN_VIEWS,
  OrderKeys,
  Dates,
  QueryMatcher,
  QueryParser,
  TaskSorter,
  type BuiltinView,
  type BuiltinViewId,
  type PlainDate,
  type Priority,
  type Project,
  type QueryNode,
  type Section,
  type Task,
  Terms,
} from "@waymark/core";
import {
  type AddDefaults,
  WorkspaceStates,
  ReadingContexts,
  type WorkspaceState,
} from "@waymark/sync";

import { dateTextOf, type DateText } from "./date-text.ts";
import { problemFrom, type QueryProblem } from "./filters.ts";
import { fitOf } from "./fit.ts";
import { projectTree } from "./ordering.ts";
import { mayEdit } from "./people.ts";
import { projectsOfTeam, teamsOf } from "./teams.ts";
import { trashOf } from "./trash.ts";

/** The parts of Settings, in the order they are listed. */
export const SETTINGS_SECTIONS = [
  ["general", "General"],
  ["appearance", "Appearance"],
  ["notifications", "Notifications"],
  ["security", "Security"],
  ["people", "People"],
  ["data", "Your Data"],
  ["integrations", "Integrations"],
] as const;

/** A part of Settings. */
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number][0];

/** Identifies what the main pane shows. */
export type ViewRef =
  | { readonly kind: "builtin"; readonly id: BuiltinViewId }
  | { readonly kind: "project"; readonly id: string }
  | { readonly kind: "team"; readonly id: string }
  | { readonly kind: "label"; readonly name: string }
  | { readonly kind: "saved"; readonly id: string }
  | { readonly kind: "query"; readonly query: string }
  | { readonly kind: "trash" }
  | { readonly kind: "completed" }
  /** Lists kept to start projects from. */
  | { readonly kind: "templates" }
  /** Reminders that went off, and what others did. */
  | { readonly kind: "notifications" }
  /** What the account is set to, one part at a time. */
  | { readonly kind: "settings"; readonly section: SettingsSection }
  /** How to use Waymark; a part of it is shown first, if one is named. */
  | { readonly kind: "help"; readonly part?: string }
  /** Every list of places, and which of them the sidebar shows. */
  | {
      readonly kind: "manage";
      /** Which list; the projects when there is none. */
      readonly part?: string;
      /** Whether the field for a new one is open. */
      readonly adding?: boolean;
    }
  /** What is new in each version. */
  | { readonly kind: "changes" }
  /** Goals and streaks, for people who turn them on. */
  | { readonly kind: "progress" }
  /** What happened, everywhere or in one project, team, or task. */
  | {
      readonly kind: "history";
      readonly of: "all" | "project" | "task";
      readonly id: string;
    };

/** A view of something other than open tasks, such as what was deleted, finished, or done. */
export type RecordRef = Extract<
  ViewRef,
  {
    kind:
      | "trash"
      | "completed"
      | "progress"
      | "history"
      | "templates"
      | "notifications"
      | "settings"
      | "help"
      | "manage"
      | "changes";
  }
>;

const RECORD_KINDS: readonly RecordRef["kind"][] = [
  "trash",
  "completed",
  "progress",
  "history",
  "templates",
  "notifications",
  "settings",
  "help",
  "manage",
  "changes",
];

/** True for views of something other than open tasks. */
export function isRecord(ref: ViewRef): ref is RecordRef {
  return RECORD_KINDS.some((kind) => kind === ref.kind);
}

/** A task with the sub-tasks shown under it. */
export interface TaskNode {
  readonly task: Task;
  readonly depth: number;
  /** Whether sub-tasks come after it in the tree, or would if it were not folded. */
  readonly isParent?: boolean;
}

/** A titled group of tasks. */
export interface TaskGroup {
  readonly key: string;
  readonly title: string | null;
  /** The section a group stands for, so tasks can be added to it. */
  readonly sectionId: string | null;
  readonly nodes: readonly TaskNode[];
  /** What dropping a task into this group changes; absent where a drop means nothing. */
  readonly drop?: DropTarget;
  /** The project a heading stands for, among others in the view. */
  readonly projectId?: string;
  /** The key of the project's group that a section is under, where a view has several projects. */
  readonly within?: string;
  /** How many tasks are under the heading, also in what is under it. */
  readonly count?: number;
  /** Whether it is folded away and where that is kept; absent when it cannot be. */
  readonly fold?: {
    readonly place: {
      readonly kind: "section" | "project" | "named";
      readonly id: string;
    };
    readonly folded: boolean;
  };
}

/** What a group stands for when a task is dragged into it. */
export type DropTarget =
  | {
      readonly kind: "section";
      readonly projectId: string;
      readonly sectionId: string | null;
    }
  | { readonly kind: "date"; readonly date: string | null }
  | { readonly kind: "priority"; readonly priority: Priority }
  | { readonly kind: "project"; readonly projectId: string }
  | { readonly kind: "assignee"; readonly userId: string | null }
  | { readonly kind: "label"; readonly label: string | null };

/** Everything the main pane renders. */
export interface ResolvedView {
  readonly title: string;
  readonly query: string;
  readonly error: QueryProblem | null;
  readonly groups: readonly TaskGroup[];
  readonly count: number;
  readonly defaults: AddDefaults;
  readonly editableQuery: boolean;
}

/** What a task gets from a view that says nothing about new ones. */
export const NO_DEFAULTS: AddDefaults = {
  projectId: null,
  sectionId: null,
  due: null,
  labels: [],
};

/** History and progress list no tasks, so as views of tasks they are empty. */
const NO_TASKS: ResolvedView = {
  title: "",
  query: "",
  error: null,
  groups: [],
  count: 0,
  defaults: NO_DEFAULTS,
  editableQuery: false,
};

/** Quote a name for a query when it contains anything but letters, digits, and dashes. */
export function quoteName(name: string): string {
  return /^[\p{L}\p{N}_-]+$/u.test(name) ? name : `"${name}"`;
}

/** The query that finds every word typed, in any order, wherever text is kept. */
export function searchQuery(typed: string): string {
  return `search: ${typed.trim().replaceAll(/[&|!(),"\\]/g, String.raw`\$&`)}`;
}

/** Open, live tasks in live projects. */
function openTasks(state: WorkspaceState): Task[] {
  return liveTasks(state, false);
}

/** Live tasks in live projects, either the open or the completed ones. */
function liveTasks(state: WorkspaceState, completed: boolean): Task[] {
  return [...state.task.values()].filter((task) => {
    const project = state.project.get(task.projectId);
    return (
      (task.completedAt !== null) === completed &&
      task.deletedAt === null &&
      project?.deletedAt === null &&
      project.archivedAt === null
    );
  });
}

/** A project's own tasks, which are there to see even when it is archived. */
function tasksIn(
  state: WorkspaceState,
  projectId: string,
  completed: boolean,
): Task[] {
  return state.project.get(projectId)?.deletedAt === null
    ? [...state.task.values()].filter(
        (task) =>
          task.projectId === projectId &&
          (task.completedAt !== null) === completed &&
          task.deletedAt === null,
      )
    : [];
}

/** Whether a view takes new tasks; a team's view does not say which project they would go to. */
export function takesTasks(
  state: WorkspaceState,
  ref: ViewRef,
  view: ResolvedView,
): boolean {
  const { projectId } = view.defaults;
  return (
    !isRecord(ref) &&
    ref.kind !== "team" &&
    (projectId === null || acceptsTasks(state, projectId))
  );
}

/** Whether tasks can be added to a project: not to one that is put away or only to be read. */
export function acceptsTasks(
  state: WorkspaceState,
  projectId: string,
): boolean {
  const project = state.project.get(projectId);
  return (
    project?.deletedAt === null &&
    project.archivedAt === null &&
    mayEdit(state, projectId)
  );
}

/** Open tasks whose titles hold every word typed, the closest first. */
export function findTasks(
  state: WorkspaceState,
  typed: string,
  limit: number,
): Task[] {
  if (typed.trim() === "") {
    return [];
  }
  const words = Terms.searchParts(typed);
  return openTasks(state)
    .flatMap((task) => {
      const fit = fitOf(task.title, words);
      return fit === null ? [] : [{ task, fit }];
    })
    .sort(
      (a, b) => a.fit - b.fit || OrderKeys.compare(a.task.title, b.task.title),
    )
    .slice(0, limit)
    .map(({ task }) => task);
}

/** Order tasks as a tree: each parent followed by its sub-tasks, by manual order, also when it is folded. */
function asTree(tasks: readonly Task[]): TaskNode[] {
  const ids = new Set(tasks.map((task) => task.id));
  const children = new Map<string | null, Task[]>();
  for (const task of tasks) {
    const parent =
      task.parentId !== null && ids.has(task.parentId) ? task.parentId : null;
    children.set(parent, [...(children.get(parent) ?? []), task]);
  }
  const nodes: TaskNode[] = [];
  const visit = (parent: string | null, depth: number): void => {
    for (const task of TaskSorter.sort(children.get(parent) ?? [], "manual")) {
      nodes.push({ task, depth, isParent: children.has(task.id) });
      visit(task.id, depth + 1);
    }
  };
  visit(null, 0);
  return nodes;
}

/** Flat nodes in smart order. */
function flat(tasks: readonly Task[]): TaskNode[] {
  return TaskSorter.sort(tasks, "smart").map((task) => ({ task, depth: 0 }));
}

/** Every section that is not put away, in order, by the project it is in. */
function sectionsByProject(
  state: WorkspaceState,
): ReadonlyMap<string, readonly Section[]> {
  const shown = [...state.section.values()]
    .filter(({ deletedAt, archivedAt }) => (deletedAt ?? archivedAt) === null)
    .sort((a, b) => OrderKeys.compare(a.order, b.order));
  return Map.groupBy(shown, ({ projectId }) => projectId);
}

/** Group a project's tasks by section, the unsectioned ones first. */
function bySection(
  projectId: string,
  sections: readonly Section[],
  tasks: readonly Task[],
): TaskGroup[] {
  const kept = Map.groupBy(tasks, ({ sectionId }) => sectionId);
  return [
    {
      key: "none",
      title: null,
      sectionId: null,
      nodes: asTree(kept.get(null) ?? []),
      drop: { kind: "section", projectId, sectionId: null },
    },
    ...sections.map((section) => ({
      key: section.id,
      title: section.name,
      sectionId: section.id,
      nodes: asTree(kept.get(section.id) ?? []),
      drop: { kind: "section", projectId, sectionId: section.id } as const,
    })),
  ];
}

/** Group dated tasks by day, overdue first. */
function byDay(
  tasks: readonly Task[],
  today: PlainDate,
  dates: DateText,
): TaskGroup[] {
  const todayIso = Dates.format(today);
  const groups = new Map<string, Task[]>();
  for (const task of tasks) {
    const date = task.due?.date ?? "";
    const key = date < todayIso ? "overdue" : date;
    groups.set(key, [...(groups.get(key) ?? []), task]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) =>
      a === "overdue" ? -1 : b === "overdue" ? 1 : OrderKeys.compare(a, b),
    )
    .map(([key, list]) => ({
      key,
      title:
        key === "overdue" ? "Overdue" : dates.heading(Dates.parse(key), today),
      sectionId: null,
      nodes: flat(list),
      ...(key === "overdue"
        ? {}
        : { drop: { kind: "date", date: key } as const }),
    }));
}

/** Split Today's tasks into Overdue and Today. */
function overdueAndToday(
  tasks: readonly Task[],
  today: PlainDate,
  dates: DateText,
): TaskGroup[] {
  const todayIso = Dates.format(today);
  const overdue = tasks.filter(
    (task) => (task.due?.date ?? todayIso) < todayIso,
  );
  const rest = tasks.filter((task) => !overdue.includes(task));
  const groups: TaskGroup[] = [];
  if (overdue.length > 0) {
    groups.push({
      key: "overdue",
      title: "Overdue",
      sectionId: null,
      nodes: flat(overdue),
    });
  }
  groups.push({
    key: "today",
    title: overdue.length > 0 ? dates.heading(today, today) : null,
    sectionId: null,
    nodes: flat(rest),
    drop: { kind: "date", date: todayIso },
  });
  return groups;
}

/** A query on one line, as its field shows it, so that an error's place is the same in both. */
function oneLine(query: string): string {
  return query.replace(/[\r\n]/g, " ");
}

/** Parse a query and keep the tasks matching any of its lists. */
function runQuery(
  state: WorkspaceState,
  query: string,
  now: Date,
  completed = false,
): { tasks: Task[]; lists: QueryNode[]; error: ResolvedView["error"] } {
  try {
    const lists = QueryParser.parse(
      query,
      new ReadingContexts(state).forLine(now),
    );
    const context = new ReadingContexts(state).forQuery(now);
    const tasks = liveTasks(state, completed).filter((task) =>
      lists.some((node) => QueryMatcher.matches(task, node, context)),
    );
    return { tasks, lists, error: null };
  } catch (error: unknown) {
    return { tasks: [], lists: [], error: problemFrom(error) };
  }
}

/** How many tasks a group lists, without the sub-tasks shown under one of them. */
export function topCount({ nodes }: TaskGroup): number {
  // By their parents and not by depth, as a sorted list shows sub-tasks without it.
  const listed = new Set(nodes.map(({ task }) => task.id));
  return nodes.filter(({ task }) => !listed.has(task.parentId ?? "")).length;
}

/** What tasks outside every section are under, once a project has sections. */
const LOOSE = "No Section";

/** What a group stands under; null for a group that needs no heading. */
export function headingOf(
  group: TaskGroup,
  groups: readonly TaskGroup[],
): string | null {
  if (group.title !== null) {
    return group.title;
  }
  return groups.some(({ sectionId }) => sectionId !== null) ? LOOSE : null;
}

/** How many tasks groups list, without the sub-tasks shown under one of them. */
function countOf(groups: readonly TaskGroup[]): number {
  return groups.reduce((sum, group) => sum + topCount(group), 0);
}

/** Every project that is not put away, the Inbox first, then the user's own, then those in teams. */
function projectsInOrder(state: WorkspaceState): Project[] {
  const own = projectTree(state).map(({ project }) => project);
  const inbox = WorkspaceStates.inboxOf(state);
  return [
    ...(inbox === undefined ? [] : [inbox]),
    ...own,
    ...teamsOf(state).flatMap((team) => projectsOfTeam(state, team.id)),
  ];
}

/** Tasks under the name of the project each is in, and there under its sections that have any. */
function byProject(
  state: WorkspaceState,
  projects: readonly Project[],
  tasks: readonly Task[],
): TaskGroup[] {
  const kept = new Map<string, Task[]>();
  for (const task of tasks) {
    const list = kept.get(task.projectId) ?? [];
    list.push(task);
    kept.set(task.projectId, list);
  }
  const sections = sectionsByProject(state);
  return projects.flatMap(({ id, name }) => {
    const own = sections.get(id) ?? [];
    const all = kept.get(id) ?? [];
    const [loose, ...inside] = bySection(id, own, all);
    // What is in a section that was put away shows here too, so that everything is everything.
    const shown = new Set<string | null>(own.map((section) => section.id));
    const nodes = asTree(all.filter(({ sectionId }) => !shown.has(sectionId)));
    return loose === undefined
      ? []
      : [
          { ...loose, key: id, title: name, projectId: id, nodes },
          ...inside
            .filter((section) => section.nodes.length > 0)
            .map((section) => ({ ...section, within: id })),
        ];
  });
}

/** A built-in view's groups. */
function builtinGroups(
  state: WorkspaceState,
  grouping: BuiltinView["grouping"],
  tasks: readonly Task[],
  now: Date,
): TaskGroup[] {
  const today = new ReadingContexts(state).localDate(now);
  switch (grouping) {
    case "day":
      return byDay(tasks, today, dateTextOf(state));
    case "overdueToday":
      return overdueAndToday(tasks, today, dateTextOf(state));
    case "project":
      return byProject(state, projectsInOrder(state), tasks);
    case "none":
      return [];
  }
}

/** Resolve a built-in view. */
function builtin(
  state: WorkspaceState,
  id: BuiltinViewId,
  now: Date,
): ResolvedView {
  const view =
    BUILTIN_VIEWS.find((candidate) => candidate.id === id) ?? BUILTIN_VIEWS[0];
  if (view === undefined || id === "inbox") {
    const inbox = [...state.project.values()].find(
      (project) => project.isInbox,
    );
    return projectView(state, inbox?.id ?? "");
  }
  const { tasks, error } = runQuery(state, view.query, now);
  const groups = builtinGroups(state, view.grouping, tasks, now);
  const defaults =
    id === "today" ? { ...NO_DEFAULTS, due: "today" as const } : NO_DEFAULTS;
  return {
    title: view.name,
    query: view.query,
    error,
    groups,
    count: countOf(groups),
    defaults,
    editableQuery: false,
  };
}

/** Resolve a project view: the project's tasks as a tree, grouped by section. */
function projectView(state: WorkspaceState, projectId: string): ResolvedView {
  const project = state.project.get(projectId);
  const tasks = tasksIn(state, projectId, false);
  const groups =
    project === undefined
      ? []
      : bySection(
          projectId,
          sectionsByProject(state).get(projectId) ?? [],
          tasks,
        );
  return {
    title: project?.name ?? "Missing Project",
    query: `#${quoteName(project?.name ?? "")}`,
    error: null,
    groups,
    count: countOf(groups),
    defaults: { ...NO_DEFAULTS, projectId },
    editableQuery: false,
  };
}

/** Resolve a team's view: the tasks of its projects, one group for each. */
function teamView(state: WorkspaceState, teamId: string): ResolvedView {
  const name = state.team.get(teamId)?.name;
  const tasks = openTasks(state);
  const groups = byProject(state, projectsOfTeam(state, teamId), tasks);
  return {
    title: name ?? "Missing Team",
    query: name === undefined ? "" : `team: ${quoteName(name)}`,
    error: null,
    groups,
    count: countOf(groups),
    defaults: NO_DEFAULTS,
    editableQuery: true,
  };
}

/** Resolve a query-backed view (label, filter, or ad hoc query). */
function queryView(
  state: WorkspaceState,
  title: string,
  written: string,
  now: Date,
  defaults: AddDefaults,
): ResolvedView {
  const query = oneLine(written);
  const { tasks, lists, error } = runQuery(state, query, now);
  const context = new ReadingContexts(state).forQuery(now);
  const groups: TaskGroup[] =
    lists.length > 1
      ? lists.map((node, index) => ({
          key: `list-${String(index)}`,
          title: query.split(",")[index]?.trim() ?? null,
          sectionId: null,
          nodes: flat(
            tasks.filter((task) => QueryMatcher.matches(task, node, context)),
          ),
        }))
      : [{ key: "all", title: null, sectionId: null, nodes: flat(tasks) }];
  return {
    title,
    query,
    error,
    groups,
    count: countOf(groups),
    defaults,
    editableQuery: true,
  };
}

/** Trashed tasks, newest first; the count is of everything in the trash. */
function trashView(state: WorkspaceState): ResolvedView {
  const { things, tasks } = trashOf(state);
  const groups = [
    {
      key: "trash",
      title: things.length === 0 ? null : "Tasks",
      sectionId: null,
      nodes: tasks,
    },
  ];
  return {
    title: "Trash",
    query: "",
    error: null,
    groups,
    count: things.length + tasks.length,
    defaults: NO_DEFAULTS,
    editableQuery: false,
  };
}

/** The local date a timestamp falls on, as an ISO date. */
function localIso(state: WorkspaceState, timestamp: string): string {
  return Dates.format(
    new ReadingContexts(state).localDate(new Date(timestamp)),
  );
}

/** Completed tasks grouped by the day they were completed, newest first. */
function completedView(state: WorkspaceState, now: Date): ResolvedView {
  const today = new ReadingContexts(state).localDate(now);
  const done = newestFirst(liveTasks(state, true));
  const days = new Map<string, Task[]>();
  for (const task of done) {
    const day = localIso(state, task.completedAt ?? "");
    days.set(day, [...(days.get(day) ?? []), task]);
  }
  const groups = [...days.entries()].map(([day, list]) => ({
    key: day,
    title: dateTextOf(state).heading(Dates.parse(day), today),
    sectionId: null,
    nodes: list.map((task) => ({ task, depth: 0 })),
  }));
  return {
    title: "Completed",
    query: "",
    error: null,
    groups,
    count: done.length,
    defaults: NO_DEFAULTS,
    editableQuery: false,
  };
}

/** Tasks ordered by completion time, newest first. */
export function newestFirst(tasks: readonly Task[]): Task[] {
  return [...tasks].sort((a, b) =>
    OrderKeys.compare(b.completedAt ?? "", a.completedAt ?? ""),
  );
}

/** The project a view lists, for views that show one project. */
function projectOfView(state: WorkspaceState, ref: ViewRef): string | null {
  if (ref.kind === "project") {
    return ref.id;
  }
  return ref.kind === "builtin" && ref.id === "inbox"
    ? (WorkspaceStates.inboxOf(state)?.id ?? null)
    : null;
}

/** The query behind a query-backed view, or null for other views. */
function queryOfView(state: WorkspaceState, ref: ViewRef): string | null {
  if (ref.kind === "builtin") {
    return builtinQuery(ref.id);
  }
  if (ref.kind === "label") {
    return `@${quoteName(ref.name)}`;
  }
  return ref.kind === "saved" ? (state.view.get(ref.id)?.query ?? null) : null;
}

/** The completed tasks that belong to a view, for its Show Completed option. */
export function completedFor(
  state: WorkspaceState,
  ref: ViewRef,
  now: Date,
): Task[] {
  if (ref.kind === "team") {
    return liveTasks(state, true).filter(
      (task) => state.project.get(task.projectId)?.teamId === ref.id,
    );
  }
  const projectId = projectOfView(state, ref);
  if (projectId !== null) {
    return tasksIn(state, projectId, true);
  }
  const query = queryOfView(state, ref);
  return query === null ? [] : runQuery(state, oneLine(query), now, true).tasks;
}

/** The query behind a built-in view. */
function builtinQuery(id: BuiltinViewId): string {
  return BUILTIN_VIEWS.find((view) => view.id === id)?.query ?? "";
}

/** Resolve a filter. */
function savedView(state: WorkspaceState, id: string, now: Date): ResolvedView {
  const view = state.view.get(id);
  return queryView(
    state,
    view?.name ?? "Missing Filter",
    view?.query ?? "",
    now,
    NO_DEFAULTS,
  );
}

/** Resolve a view that shows one part of finished or deleted work, or no tasks at all. */
function recordView(
  state: WorkspaceState,
  kind: RecordRef["kind"],
  now: Date,
): ResolvedView {
  if (kind === "trash") {
    return trashView(state);
  }
  return kind === "completed" ? completedView(state, now) : NO_TASKS;
}

/** Resolve any view. */
export function resolveView(
  state: WorkspaceState,
  ref: ViewRef,
  now: Date,
): ResolvedView {
  if (isRecord(ref)) {
    return recordView(state, ref.kind, now);
  }
  switch (ref.kind) {
    case "builtin":
      return builtin(state, ref.id, now);
    case "project":
      return projectView(state, ref.id);
    case "team":
      return teamView(state, ref.id);
    case "label":
      return queryView(state, `@${ref.name}`, `@${quoteName(ref.name)}`, now, {
        ...NO_DEFAULTS,
        labels: [ref.name],
      });
    case "saved":
      return savedView(state, ref.id, now);
    case "query":
      return queryView(state, "Search", ref.query, now, NO_DEFAULTS);
  }
}

/** The number of open tasks due today or overdue, for the sidebar. */
export function todayCount(state: WorkspaceState, now: Date): number {
  return builtin(state, "today", now).count;
}
