/** @file Completed tasks stay a moment, crossed out and fading, so it is clear what happened (P6). */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import type { Task } from "@waymark/core";
import type { Command, WorkspaceState } from "@waymark/sync";

/** How long a completed task stays, as long as its animation in the stylesheet. */
const LEAVE_MS = 300;

/** The tasks on their way out, as they were before. */
export type LeavingTasks = ReadonlyMap<string, Task>;

const NONE: LeavingTasks = new Map();

/** The tasks on their way out of the list around a row. */
export const LeavingContext = createContext<LeavingTasks>(NONE);

/** Whether a task is on its way out of the list this is in. */
export function useIsLeaving(taskId: string): boolean {
  return useContext(LeavingContext).has(taskId);
}

/** Whether the reader wants no movement, in Waymark or on the whole device. */
export function isStill(): boolean {
  return (
    document.documentElement.dataset["motion"] === "off" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * The open tasks that commands complete, with the sub-tasks that went with them. A task that
 * repeats leaves too, though only to come back on its next day; its sub-tasks stay open.
 */
function completedBy(
  commands: readonly Command[],
  before: WorkspaceState,
  after: WorkspaceState,
): Task[] {
  const ids = new Set(
    commands.flatMap((command) =>
      command.type === "complete" ? [command.taskId] : [],
    ),
  );
  const goes = ({ id }: Task): boolean =>
    ids.has(id) || (after.task.get(id)?.completedAt ?? null) !== null;
  return ids.size === 0
    ? []
    : [...before.task.values()].filter(
        (task) => task.completedAt === null && goes(task),
      );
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
  const [leaving, setLeaving] = useState(NONE);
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
      const tasks = isStill() ? [] : completedBy(commands, before, after);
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
      }, LEAVE_MS);
      timers.current.add(timer);
    },
    [],
  );
  const stop = useCallback(() => {
    setLeaving(NONE);
  }, []);
  return { leaving, leave, stop };
}

/** The state a list is drawn from: tasks on their way out are still as they were. */
export function withLeaving(
  state: WorkspaceState,
  leaving: LeavingTasks,
): WorkspaceState {
  return leaving.size === 0
    ? state
    : { ...state, task: new Map([...state.task, ...leaving]) };
}
