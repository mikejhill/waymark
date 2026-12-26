/** @file Filters: queries kept under a name, which the sidebar lists. */

import { QueryParser, QueryError, type SavedView } from "@waymark/core";
import {
  EntityActions,
  ReadingContexts,
  type ActionContext,
  type Command,
} from "@waymark/sync";

import { mayEdit } from "./people.ts";

/** The longest name a filter can have. */
const MAX_NAME = 60;

/** The longest query a filter can have. */
const MAX_QUERY = 1024;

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

/** A failure to read a query as a problem to show; anything else is thrown on. */
export function problemFrom(error: unknown): QueryProblem {
  if (error instanceof QueryError) {
    return { message: error.message, start: error.position, end: error.end };
  }
  throw error;
}

/** What is wrong with a query, or null when it can be run. */
export function queryProblem(
  context: ActionContext,
  query: string,
): QueryProblem | null {
  if (query.trim() === "") {
    return {
      message: "Type what to find, such as today & @home.",
      start: 0,
      end: 0,
    };
  }
  if (query.trim().length > MAX_QUERY) {
    const cut = query.length - query.trimStart().length + MAX_QUERY;
    // A character outside the basic plane takes two places; none is cut in half.
    const half = /^[\uDC00-\uDFFF]/.test(query.slice(cut));
    return {
      message: `A query can have ${String(MAX_QUERY)} characters.`,
      start: half ? cut - 1 : cut,
      end: query.trimEnd().length,
    };
  }
  try {
    QueryParser.parse(
      query,
      new ReadingContexts(context.state).forLine(context.now),
    );
    return null;
  } catch (error: unknown) {
    return problemFrom(error);
  }
}

/** The result for a query with a problem. */
function refused(problem: QueryProblem): FilterResult {
  return { ok: false, error: problem.message, query: problem };
}

/** Commands keeping a query as a filter. */
export function addFilter(
  context: ActionContext,
  name: string,
  query: string,
): FilterResult {
  const error =
    name.trim() === ""
      ? "Give the filter a name."
      : name.trim().length > MAX_NAME
        ? `A filter's name can have ${String(MAX_NAME)} characters.`
        : null;
  if (error !== null) {
    return { ok: false, error };
  }
  const problem = queryProblem(context, query);
  return problem === null
    ? {
        ok: true,
        commands: new EntityActions(context).addView(name.trim(), query.trim()),
      }
    : refused(problem);
}

/** Commands changing what a filter finds. */
export function changeFilter(
  context: ActionContext,
  id: string,
  query: string,
): FilterResult {
  const problem = queryProblem(context, query);
  return problem === null
    ? {
        ok: true,
        commands: [
          new EntityActions(context).update({
            kind: "view",
            id,
            changes: { query: query.trim() },
          }),
        ],
      }
    : refused(problem);
}

/** The filter with this id that the reader may change, if it is one. */
export function ownFilter(
  { state }: Pick<ActionContext, "state">,
  id: string,
): SavedView | null {
  const view = state.view.get(id);
  return view?.deletedAt === null && mayEdit(state, view.teamId ?? null)
    ? view
    : null;
}
