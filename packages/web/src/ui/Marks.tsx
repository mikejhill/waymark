/** @file The tasks selected together, for one action on all of them. */

import type { Task } from "@waymark/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { MarkedTasks } from "./marked-tasks.ts";

/** The selection. Its functions are always the same ones. */
export interface Marks {
  readonly ids: ReadonlySet<string>;
  readonly toggle: (taskId: string) => void;
  readonly set: (taskIds: readonly string[]) => void;
  readonly clear: () => void;
}

/** Keep which tasks are selected. */
export function useMarks(): Marks {
  const [ids, setIds] = useState(MarkedTasks.none);
  const toggle = useCallback((taskId: string) => {
    setIds((current) => MarkedTasks.toggled(current, taskId));
  }, []);
  const set = useCallback((taskIds: readonly string[]) => {
    setIds(new Set(taskIds));
  }, []);
  const clear = useCallback(() => {
    setIds(MarkedTasks.none);
  }, []);
  return useMemo(
    () => ({ ids, toggle, set, clear }),
    [ids, toggle, set, clear],
  );
}

/** The selected tasks of those in sight, and a way to read them that is always the same. */
export function useMarked(
  visible: readonly Task[],
  ids: ReadonlySet<string>,
): readonly [readonly Task[], () => readonly Task[]] {
  const marked = useMemo(() => MarkedTasks.among(visible, ids), [visible, ids]);
  // Read by a tap, which comes after the drawing that shows the marks.
  const latest = useRef<readonly Task[]>([]);
  useEffect(() => {
    latest.current = marked;
  }, [marked]);
  const read = useCallback(() => latest.current, []);
  return [marked, read];
}
