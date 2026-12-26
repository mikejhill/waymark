/** @file Public surface of the query feature. */

export { matches } from "./evaluate.ts";
export { FILTER_WORDS, parseQuery, type QueryNode } from "./parser.ts";
export { waysToMatch } from "./wishes.ts";
export type { DateOp, QueryContext, Term, Wish } from "./terms.ts";
export { searchParts } from "./terms.ts";
