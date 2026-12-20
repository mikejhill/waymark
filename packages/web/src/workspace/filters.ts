/** @file Filters: queries kept under a name, which the sidebar lists. */

import { parseQuery, QueryError, type SavedView } from "@waymark/core";
import {
  addView,
  lineContextFor,
  updateCommand,
  type ActionContext,
  type Command,
} from "@waymark/sync";

import { mayEdit } from "./people.js";

/** The longest name a filter can have. */
const MAX_NAME = 60;

/** The longest query a filter can have. */
const MAX_QUERY = 1024;

/** Commands for a filter, or why there are none. */
export type FilterResult =
  | { readonly ok: true; readonly commands: readonly Command[] }
  | { readonly ok: false; readonly error: string };

/** What is wrong with a query, or null when it can be run. */
export function queryProblem(
  context: ActionContext,
  query: string,
): string | null {
  if (query.trim() === "") {
    return "Type what to find, such as today & @home.";
  }
  if (query.trim().length > MAX_QUERY) {
    return `A query can have ${String(MAX_QUERY)} characters.`;
  }
  try {
    parseQuery(query, lineContextFor(context.state, context.now));
    return null;
  } catch (error: unknown) {
    if (error instanceof QueryError) {
      return error.message;
    }
    throw error;
  }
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
        : queryProblem(context, query);
  return error === null
    ? { ok: true, commands: addView(context, name.trim(), query.trim()) }
    : { ok: false, error };
}

/** Commands changing what a filter finds. */
export function changeFilter(
  context: ActionContext,
  id: string,
  query: string,
): FilterResult {
  const error = queryProblem(context, query);
  return error === null
    ? {
        ok: true,
        commands: [
          updateCommand(context, {
            kind: "view",
            id,
            changes: { query: query.trim() },
          }),
        ],
      }
    : { ok: false, error };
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
