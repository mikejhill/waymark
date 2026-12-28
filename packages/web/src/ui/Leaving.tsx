/** @file Completed tasks stay a moment, crossed out and fading, so it is clear what happened (P6). */

import type { Command, WorkspaceState } from "@waymark/sync";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { Departures, type LeavingTasks } from "./departures.ts";
import { Motion } from "./motion.ts";

/** The tasks on their way out of the list around a row. */
// eslint-disable-next-line no-restricted-syntax -- React shares a context by the constant that holds it
export const LeavingContext = createContext<LeavingTasks>(Departures.none);

/** Whether a task is on its way out of the list this is in. */
export function useIsLeaving(taskId: string): boolean {
  return useContext(LeavingContext).has(taskId);
}

/** Keeps completed tasks for their last moment. */
export function useLeaving(): {
  readonly leaving: LeavingTasks;
  /** Keep what commands completed for a moment, given the state before and after them. */
  readonly leave: (
    commands: readonly Command[],
    before: WorkspaceState,
    after: WorkspaceState,
  ) => void;
  /** Let every one go at once, as when completing is undone. */
  readonly stop: () => void;
} {
  const [leaving, setLeaving] = useState(Departures.none);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const running = timers.current;
    return () => {
      running.forEach(clearTimeout);
    };
  }, []);
  const leave = useCallback(
    (
      commands: readonly Command[],
      before: WorkspaceState,
      after: WorkspaceState,
    ) => {
      const tasks = Motion.isStill()
        ? []
        : Departures.completedBy(commands, before, after);
      if (tasks.length === 0) {
        return;
      }
      setLeaving(
        (current) =>
          new Map([
            ...current,
            ...tasks.map((task) => [task.id, task] as const),
          ]),
      );
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        const gone = new Set(tasks.map((task) => task.id));
        setLeaving(
          (current) => new Map([...current].filter(([id]) => !gone.has(id))),
        );
      }, Motion.time(Departures.leaveMs));
      timers.current.add(timer);
    },
    [],
  );
  const stop = useCallback(() => {
    // Or one of them would end the time of a task that is completed again.
    timers.current.forEach(clearTimeout);
    timers.current.clear();
    setLeaving(Departures.none);
  }, []);
  return { leaving, leave, stop };
}
