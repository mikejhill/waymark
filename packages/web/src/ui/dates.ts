/** @file Dates the way the signed-in account wants them, for parts that show little else of it. */

import { dateTextOf, type DateText } from "../workspace/index.ts";
import { useWorkspaceState } from "./workspace-store.ts";

/** Writes dates in the account's format. */
export function useDates(): DateText {
  return dateTextOf(useWorkspaceState());
}
