/** @file The completed tasks of a view. */

import {
  BUILTIN_VIEWS,
  Dates,
  type BuiltinViewId,
  type Task,
} from "@waymark/core";
import {
  ReadingContexts,
  WorkspaceStates,
  type WorkspaceState,
} from "@waymark/sync";

import { DateFormats } from "./date-text.ts";
import { ViewContents } from "./view-contents.ts";
import { Views, type ResolvedView, type ViewRef } from "./views.ts";

/** Finds the completed tasks a view is about. */
export class CompletedTasks {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Completed tasks grouped by the day they were completed, newest first. */
  view(now: Date): ResolvedView {
    const today = new ReadingContexts(this.#state).localDate(now);
    const done = Views.newestFirst(new ViewContents(this.#state).live(true));
    const days = new Map<string, Task[]>();
    for (const task of done) {
      const day = this.#localIso(task.completedAt ?? "");
      days.set(day, [...(days.get(day) ?? []), task]);
    }
    const groups = [...days.entries()].map(([day, list]) => ({
      key: day,
      title: DateFormats.textOf(this.#state).heading(Dates.parse(day), today),
      sectionId: null,
      nodes: list.map((task) => ({ task, depth: 0 })),
    }));
    return {
      title: "Completed",
      query: "",
      error: null,
      groups,
      count: done.length,
      defaults: Views.noDefaults,
      editableQuery: false,
    };
  }

  /** The completed tasks that belong to a view, for its Show Completed option. */
  of(ref: ViewRef, now: Date): Task[] {
    if (ref.kind === "team") {
      return new ViewContents(this.#state)
        .live(true)
        .filter(
          (task) => this.#state.project.get(task.projectId)?.teamId === ref.id,
        );
    }
    const projectId = this.#projectOfView(ref);
    if (projectId !== null) {
      return new ViewContents(this.#state).in(projectId, true);
    }
    const query = this.#queryOfView(ref);
    return query === null
      ? []
      : new ViewContents(this.#state).query(Views.oneLine(query), now, true)
          .tasks;
  }

  /** The local date a timestamp falls on, as an ISO date. */
  #localIso(timestamp: string): string {
    return Dates.format(
      new ReadingContexts(this.#state).localDate(new Date(timestamp)),
    );
  }

  /** The project a view lists, for views that show one project. */
  #projectOfView(ref: ViewRef): string | null {
    if (ref.kind === "project") {
      return ref.id;
    }
    return ref.kind === "builtin" && ref.id === "inbox"
      ? (WorkspaceStates.inboxOf(this.#state)?.id ?? null)
      : null;
  }

  /** The query behind a query-backed view, or null for other views. */
  #queryOfView(ref: ViewRef): string | null {
    if (ref.kind === "builtin") {
      return CompletedTasks.#builtinQuery(ref.id);
    }
    if (ref.kind === "label") {
      return `@${Views.quoteName(ref.name)}`;
    }
    return ref.kind === "saved"
      ? (this.#state.view.get(ref.id)?.query ?? null)
      : null;
  }

  /** The query behind a built-in view. */
  static #builtinQuery(id: BuiltinViewId): string {
    return BUILTIN_VIEWS.find((view) => view.id === id)?.query ?? "";
  }
}
