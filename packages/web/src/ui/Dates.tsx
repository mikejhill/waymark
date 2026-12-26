/** @file Dates the way the signed-in account wants them, for parts that show little else of it. */

import { DateFormats, type DateText } from "../workspace/index.ts";
import { useWorkspaceState } from "./WorkspaceStore.tsx";

/** Writes dates in the account's format. */
export function useDates(): DateText {
  return DateFormats.textOf(useWorkspaceState());
}
