/** @file Showing where a query is wrong: marked where it is read, selected where it is written. */

import type { ReactElement } from "react";

import type { QueryProblem } from "../workspace/index.ts";

/** Goes to what is wrong in a query. */
export class QueryCursor {
  /** Put the cursor on the part of a query that is wrong, ready to be typed over. */
  static selectProblem(
    input: HTMLInputElement | null,
    { start, end }: QueryProblem,
  ): void {
    input?.focus();
    input?.setSelectionRange(start, end);
  }
}

/** A query with the part that is wrong marked, or the place where something is missing. */
export function MarkedQuery(props: {
  readonly query: string;
  readonly problem: QueryProblem;
}): ReactElement {
  const { query, problem } = props;
  const { start, end } = problem;
  return (
    <>
      {query.slice(0, start)}
      <mark className={start === end ? "query-wrong missing" : "query-wrong"}>
        {query.slice(start, end)}
      </mark>
      {query.slice(end)}
    </>
  );
}
