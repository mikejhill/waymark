/** @file The controller of the workspace screen, made from its parts. */

import type { Task } from "@waymark/core";
import type { Command, WorkspaceState } from "@waymark/sync";
import { useMemo } from "react";

import { Ids, type SessionUser } from "../sync/index.ts";
import type { ViewRef } from "../workspace/index.ts";
import { CommandRunner } from "./command-runner.ts";
import type { Controller, Services } from "./Controller.tsx";
import type { Drafts } from "./drafts.ts";
import type { RowWork } from "./RowWork.tsx";
import type { Toasts } from "./Toasts.tsx";
import { useEngine } from "./WorkspaceStore.tsx";

/** What the controller is made from; the functions are always the same ones. */
interface ControllerParts {
  readonly user: SessionUser;
  readonly services: Services;
  readonly drafts: Drafts;
  readonly toasts: Toasts;
  readonly leave: (
    commands: readonly Command[],
    before: WorkspaceState,
    after: WorkspaceState,
  ) => void;
  readonly stopLeaving: () => void;
  readonly navigate: (ref: ViewRef) => void;
  readonly openTask: (taskId: string | null) => void;
  readonly selectTask: (taskId: string | null) => void;
  readonly aimAt: (taskId: string | null) => void;
  readonly toggleMark: (taskId: string) => void;
  readonly workOn: (work: RowWork | null) => void;
  /** The marked tasks as they are when asked. */
  readonly marked: () => readonly Task[];
}

/** The controller, and undoing what it ran; both stay the same while their parts do. */
export function useMadeController(parts: ControllerParts): {
  readonly controller: Controller;
  readonly undo: () => void;
} {
  const engine = useEngine();
  const { user, services, drafts, leave, stopLeaving } = parts;
  const { notify, withdrawUndo } = parts.toasts;
  const { navigate, openTask, selectTask, aimAt } = parts;
  const { toggleMark, workOn, marked } = parts;
  const runner = useMemo(
    () =>
      new CommandRunner({
        engine,
        toasts: { notify, withdrawUndo },
        leave,
        stopLeaving,
      }),
    [engine, notify, withdrawUndo, leave, stopLeaving],
  );
  const controller = useMemo<Controller>(
    () => ({
      ...services,
      user,
      drafts,
      navigate,
      openTask,
      selectTask,
      aimAt,
      toggleMark,
      workOn,
      notify,
      context: () => ({
        state: engine.state,
        now: new Date(),
        newId: () => Ids.next(),
      }),
      run: (commands, label, options) => runner.run(commands, label, options),
      marking: () => marked().length > 0,
      inHand: (taskId) => {
        const all = marked();
        if (all.some((task) => task.id === taskId)) {
          return all;
        }
        const task = engine.state.task.get(taskId);
        return task === undefined ? [] : [task];
      },
    }),
    [
      services,
      user,
      drafts,
      navigate,
      openTask,
      selectTask,
      aimAt,
      toggleMark,
      workOn,
      notify,
      engine,
      runner,
      marked,
    ],
  );
  const undo = useMemo(
    () => (): void => {
      runner.undo();
    },
    [runner],
  );
  return { controller, undo };
}
