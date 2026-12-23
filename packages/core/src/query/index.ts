/** @file Public surface of the query feature. */

export { matches } from "./evaluate.js";
export { FILTER_WORDS, parseQuery, type QueryNode } from "./parser.js";
export { waysToMatch } from "./wishes.js";
export type { DateOp, QueryContext, Term, Wish } from "./terms.js";
export { searchParts } from "./terms.js";
