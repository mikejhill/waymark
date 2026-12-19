/** @file Public surface of the query feature. */

export { matches } from "./evaluate.js";
export { parseQuery, type QueryNode } from "./parser.js";
export type { DateOp, QueryContext, Term } from "./terms.js";
export { searchParts } from "./terms.js";
