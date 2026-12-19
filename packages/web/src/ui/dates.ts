/** @file Dates the way the signed-in account wants them, for parts that show little else of it. */

import { dateTextOf, type DateText } from "../workspace/index.js";
import { useWorkspaceState } from "./workspace-store.js";

/** Writes dates in the account's format. */
export function useDates(): DateText {
  return dateTextOf(useWorkspaceState());
}
