/** @file What each view shows. */

import {
  BUILTIN_VIEWS,
  QueryDates,
  QueryMatcher,
  type BuiltinViewId,
} from "@waymark/core";
import {
  ReadingContexts,
  type AddDefaults,
  type WorkspaceState,
} from "@waymark/sync";

import { CompletedTasks } from "./completed-tasks.ts";
import { Teams } from "./teams.ts";
import { TrashContents } from "./trash.ts";
import { ViewContents } from "./view-contents.ts";
import { ViewGroups } from "./view-groups.ts";
import {
  Views,
  type RecordRef,
  type ResolvedView,
  type TaskGroup,
  type ViewRef,
} from "./views.ts";

/** Works out what a view shows. */
export class ViewResolver {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Resolve any view. */
  resolve(ref: ViewRef, now: Date): ResolvedView {
    if (Views.isRecord(ref)) {
      return this.#recordView(ref.kind, now);
    }
    switch (ref.kind) {
      case "builtin":
        return this.#builtin(ref.id, now);
      case "project":
        return this.#projectView(ref.id);
      case "team":
        return this.#teamView(ref.id);
      case "label":
        return this.#queryView(
          `@${ref.name}`,
          `@${Views.quoteName(ref.name)}`,
          now,
          {
            ...Views.noDefaults,
            labels: [ref.name],
          },
        );
      case "saved":
        return this.#savedView(ref.id, now);
      case "query":
        return this.#queryView("Search", ref.query, now, Views.noDefaults);
    }
  }

  /** The number of open tasks due today or overdue, for the sidebar. */
  todayCount(now: Date): number {
    return this.#builtin("today", now).count;
  }

  /** Resolve a built-in view. */
  #builtin(id: BuiltinViewId, now: Date): ResolvedView {
    const view =
      BUILTIN_VIEWS.find((candidate) => candidate.id === id) ??
      BUILTIN_VIEWS[0];
    if (view === undefined || id === "inbox") {
      const inbox = [...this.#state.project.values()].find(
        (project) => project.isInbox,
      );
      return this.#projectView(inbox?.id ?? "");
    }
    const { tasks, error } = new ViewContents(this.#state).query(
      view.query,
      now,
    );
    const groups = new ViewGroups(this.#state).builtin(
      view.grouping,
      tasks,
      now,
    );
    const defaults =
      id === "today"
        ? { ...Views.noDefaults, due: "today" as const }
        : Views.noDefaults;
    return {
      title: view.name,
      query: view.query,
      error,
      groups,
      ...(id === "today" ? { order: "urgent" } : {}),
      ...(id === "upcoming" ? { order: "day" } : {}),
      count: Views.countOf(groups),
      defaults,
      editableQuery: false,
    };
  }

  /** Resolve a project view: the project's tasks as a tree, grouped by section. */
  #projectView(projectId: string): ResolvedView {
    const project = this.#state.project.get(projectId);
    const tasks = new ViewContents(this.#state).in(projectId, false);
    const groups =
      project === undefined
        ? []
        : ViewGroups.bySection(
            projectId,
            new ViewGroups(this.#state).sectionsByProject().get(projectId) ??
              [],
            tasks,
          );
    return {
      title: project?.name ?? "Missing Project",
      query: `#${Views.quoteName(project?.name ?? "")}`,
      error: null,
      groups,
      count: Views.countOf(groups),
      defaults: { ...Views.noDefaults, projectId },
      editableQuery: false,
    };
  }

  /** Resolve a team's view: the tasks of its projects, one group for each. */
  #teamView(teamId: string): ResolvedView {
    const name = this.#state.team.get(teamId)?.name;
    const tasks = new ViewContents(this.#state).open();
    const groups = new ViewGroups(this.#state).byProject(
      new Teams(this.#state).projectsOf(teamId),
      tasks,
    );
    return {
      title: name ?? "Missing Team",
      query: name === undefined ? "" : `team: ${Views.quoteName(name)}`,
      error: null,
      groups,
      count: Views.countOf(groups),
      defaults: Views.noDefaults,
      editableQuery: true,
    };
  }

  /** Resolve a query-backed view (label, filter, or ad hoc query). */
  #queryView(
    title: string,
    written: string,
    now: Date,
    defaults: AddDefaults,
  ): ResolvedView {
    const query = Views.oneLine(written);
    const { tasks, lists, error } = new ViewContents(this.#state).query(
      query,
      now,
    );
    const context = new ReadingContexts(this.#state).forQuery(now);
    // What asks for days is read by day, and the rest by what matters most.
    const order = QueryDates.orderOf(lists);
    const groups: TaskGroup[] =
      lists.length > 1
        ? lists.map((node, index) => ({
            key: `list-${String(index)}`,
            title: query.split(",")[index]?.trim() ?? null,
            sectionId: null,
            nodes: Views.flat(
              tasks.filter((task) => QueryMatcher.matches(task, node, context)),
              order,
            ),
          }))
        : [
            {
              key: "all",
              title: null,
              sectionId: null,
              nodes: Views.flat(tasks, order),
            },
          ];
    return {
      title,
      query,
      error,
      groups,
      order,
      count: Views.countOf(groups),
      defaults,
      editableQuery: true,
    };
  }

  /** Trashed tasks, newest first; the count is of everything in the trash. */
  #trashView(): ResolvedView {
    const { things, tasks } = new TrashContents(this.#state).all();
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
      defaults: Views.noDefaults,
      editableQuery: false,
    };
  }

  /** Resolve a filter. */
  #savedView(id: string, now: Date): ResolvedView {
    const view = this.#state.view.get(id);
    return this.#queryView(
      view?.name ?? "Missing Filter",
      view?.query ?? "",
      now,
      Views.noDefaults,
    );
  }

  /** Resolve a view that shows one part of finished or deleted work, or no tasks at all. */
  #recordView(kind: RecordRef["kind"], now: Date): ResolvedView {
    if (kind === "trash") {
      return this.#trashView();
    }
    return kind === "completed"
      ? new CompletedTasks(this.#state).view(now)
      : Views.noTasks;
  }
}
