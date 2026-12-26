/** @file The tasks a view is about. */

import {
  Comparison,
  OrderKeys,
  QueryMatcher,
  QueryParser,
  Terms,
  type QueryNode,
  type Task,
} from "@waymark/core";
import { ReadingContexts, type WorkspaceState } from "@waymark/sync";

import { FilterActions } from "./filters.ts";
import { WordFit } from "./fit.ts";
import { People } from "./people.ts";
import { Views, type ResolvedView, type ViewRef } from "./views.ts";

/** Finds the tasks a view is about. */
export class ViewContents {
  readonly #state: WorkspaceState;

  constructor(state: WorkspaceState) {
    this.#state = state;
  }

  /** Open, live tasks in live projects. */
  open(): Task[] {
    return this.live(false);
  }

  /** Live tasks in live projects, either the open or the completed ones. */
  live(completed: boolean): Task[] {
    return [...this.#state.task.values()].filter((task) => {
      const project = this.#state.project.get(task.projectId);
      return (
        (task.completedAt !== null) === completed &&
        task.deletedAt === null &&
        project?.deletedAt === null &&
        project.archivedAt === null
      );
    });
  }

  /** A project's own tasks, which are there to see even when it is archived. */
  in(projectId: string, completed: boolean): Task[] {
    return this.#state.project.get(projectId)?.deletedAt === null
      ? [...this.#state.task.values()].filter(
          (task) =>
            task.projectId === projectId &&
            (task.completedAt !== null) === completed &&
            task.deletedAt === null,
        )
      : [];
  }

  /** Whether a view takes new tasks; a team's view does not say which project they would go to. */
  canAdd(ref: ViewRef, view: ResolvedView): boolean {
    const { projectId } = view.defaults;
    return (
      !Views.isRecord(ref) &&
      ref.kind !== "team" &&
      (projectId === null || this.areTakenBy(projectId))
    );
  }

  /** Whether tasks can be added to a project: not to one that is put away or only to be read. */
  areTakenBy(projectId: string): boolean {
    const project = this.#state.project.get(projectId);
    return (
      project?.deletedAt === null &&
      project.archivedAt === null &&
      new People(this.#state).mayEdit(projectId)
    );
  }

  /** Open tasks whose titles hold every word typed, the closest first. */
  find(typed: string, limit: number): Task[] {
    if (typed.trim() === "") {
      return [];
    }
    const words = Terms.searchParts(typed);
    return this.open()
      .flatMap((task) => {
        const fit = WordFit.of(task.title, words);
        return fit === null ? [] : [{ task, fit }];
      })
      .sort((a, b) =>
        Comparison.first(
          a.fit - b.fit,
          OrderKeys.compare(a.task.title, b.task.title),
        ),
      )
      .slice(0, limit)
      .map(({ task }) => task);
  }

  /** Parse a query and keep the tasks matching any of its lists. */
  query(
    query: string,
    now: Date,
    completed = false,
  ): { tasks: Task[]; lists: QueryNode[]; error: ResolvedView["error"] } {
    try {
      const lists = QueryParser.parse(
        query,
        new ReadingContexts(this.#state).forLine(now),
      );
      const context = new ReadingContexts(this.#state).forQuery(now);
      const tasks = this.live(completed).filter((task) =>
        lists.some((node) => QueryMatcher.matches(task, node, context)),
      );
      return { tasks, lists, error: null };
    } catch (error: unknown) {
      return { tasks: [], lists: [], error: FilterActions.problemFrom(error) };
    }
  }
}
