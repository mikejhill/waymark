/** @file The controller of the workspace screen, made from its parts. */

import type { Task } from "@waymark/core";
import type { Command, WorkspaceState } from "@waymark/sync";
import { useCallback, useMemo } from "react";

import { Ids, type SessionUser } from "../sync/index.ts";
import type { ViewRef } from "../workspace/index.ts";
import { CommandRunner } from "./command-runner.ts";
import type { Controller, Services } from "./Controller.tsx";
import type { Drafts } from "./drafts.ts";
import type { Offer } from "./Overlays.tsx";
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

/** The controller, and undoing and redoing what it ran; they stay the same while their parts do. */
export function useMadeController(parts: ControllerParts): {
  readonly controller: Controller;
  readonly take: (offer: Offer) => void;
} {
  const engine = useEngine();
  const { user, services, drafts, leave, stopLeaving } = parts;
  const { notify, withdrawOffer } = parts.toasts;
  const { navigate, openTask, selectTask, aimAt } = parts;
  const { toggleMark, workOn, marked } = parts;
  const runner = useMemo(
    () =>
      new CommandRunner({
        engine,
        toasts: { notify, withdrawOffer },
        leave,
        stopLeaving,
      }),
    [engine, notify, withdrawOffer, leave, stopLeaving],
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
  const take = useCallback(
    (offer: Offer) => {
      runner.take(offer);
    },
    [runner],
  );
  return { controller, take };
}
