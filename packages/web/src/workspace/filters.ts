/** @file Filters: queries kept under a name, which the sidebar lists. */

import { QueryError, QueryParser, type SavedView } from "@waymark/core";
import {
  EntityActions,
  ReadingContexts,
  type ActionContext,
  type Command,
} from "@waymark/sync";

import { People } from "./people.ts";

/** What is wrong with a query, and the part of it that is: from `start` up to `end`. */
export interface QueryProblem {
  readonly message: string;
  readonly start: number;
  readonly end: number;
}

/** Commands for a filter, or why there are none, and where in the query when that is why. */
export type FilterResult =
  | { readonly ok: true; readonly commands: readonly Command[] }
  | {
      readonly ok: false;
      readonly error: string;
      readonly query?: QueryProblem;
    };

/** Adds and changes filters. */
export class FilterActions {
  /** The longest name a filter can have. */
  static readonly #maxName = 60;
  /** The longest query a filter can have. */
  static readonly #maxQuery = 1024;

  readonly #context: ActionContext;

  constructor(context: ActionContext) {
    this.#context = context;
  }

  /** A failure to read a query as a problem to show; anything else is thrown on. */
  static problemFrom(error: unknown): QueryProblem {
    if (error instanceof QueryError) {
      return { message: error.message, start: error.position, end: error.end };
    }
    throw error;
  }

  /** The filter with this id that the reader may change, if it is one. */
  static ownFilter(
    { state }: Pick<ActionContext, "state">,
    id: string,
  ): SavedView | null {
    const view = state.view.get(id);
    return view?.deletedAt === null &&
      new People(state).mayEdit(view.teamId ?? null)
      ? view
      : null;
  }

  /** What is wrong with a query, or null when it can be run. */
  queryProblem(query: string): QueryProblem | null {
    if (query.trim() === "") {
      return {
        message: "Type what to find, such as today & @home.",
        start: 0,
        end: 0,
      };
    }
    if (query.trim().length > FilterActions.#maxQuery) {
      const cut =
        query.length - query.trimStart().length + FilterActions.#maxQuery;
      // A character outside the basic plane takes two places; none is cut in half.
      const half = /^[\uDC00-\uDFFF]/.test(query.slice(cut));
      return {
        message: `A query can have ${String(FilterActions.#maxQuery)} characters.`,
        start: half ? cut - 1 : cut,
        end: query.trimEnd().length,
      };
    }
    try {
      QueryParser.parse(
        query,
        new ReadingContexts(this.#context.state).forLine(this.#context.now),
      );
      return null;
    } catch (error: unknown) {
      return FilterActions.problemFrom(error);
    }
  }

  /** Commands keeping a query as a filter. */
  add(name: string, query: string): FilterResult {
    const error =
      name.trim() === ""
        ? "Give the filter a name."
        : name.trim().length > FilterActions.#maxName
          ? `A filter's name can have ${String(FilterActions.#maxName)} characters.`
          : null;
    if (error !== null) {
      return { ok: false, error };
    }
    const problem = this.queryProblem(query);
    return problem === null
      ? {
          ok: true,
          commands: new EntityActions(this.#context).addView(
            name.trim(),
            query.trim(),
          ),
        }
      : FilterActions.#refused(problem);
  }

  /** Commands changing what a filter finds. */
  change(id: string, query: string): FilterResult {
    const problem = this.queryProblem(query);
    return problem === null
      ? {
          ok: true,
          commands: [
            new EntityActions(this.#context).update({
              kind: "view",
              id,
              changes: { query: query.trim() },
            }),
          ],
        }
      : FilterActions.#refused(problem);
  }

  /** The result for a query with a problem. */
  static #refused(problem: QueryProblem): FilterResult {
    return { ok: false, error: problem.message, query: problem };
  }
}
