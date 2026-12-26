/** @file What was opened lately, for the search to begin with. */

import { useEffect, useMemo } from "react";

import { Findables, Routes, type ViewRef } from "../workspace/index.ts";
import { Recents } from "./recents.ts";

/** Remember what is opened, and give what was opened before it while the search is open. */
export function useRecent(
  userId: string,
  viewRef: ViewRef,
  openId: string | null,
  searching: boolean,
): readonly string[] {
  const place = Routes.hashOf(viewRef);
  const task = openId === null ? null : Findables.taskKey(openId);
  useEffect(() => {
    // What was searched for is not a place to go back to.
    if (viewRef.kind !== "query") {
      Recents.note(userId, place);
    }
  }, [userId, viewRef.kind, place]);
  useEffect(() => {
    if (task !== null) {
      Recents.note(userId, task);
    }
  }, [userId, task]);
  return useMemo(
    () =>
      searching
        ? Recents.keysOf(userId).filter((key) => key !== place && key !== task)
        : [],
    [searching, userId, place, task],
  );
}
