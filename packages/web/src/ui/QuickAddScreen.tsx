/** @file Quick add with nothing behind it, for the small window of the phone app (P1). */

import type { Task } from "@waymark/core";
import { useEffect, useState, type ReactElement } from "react";

import { PhoneApp } from "../shared/phone-app.ts";
import type { AskedAdd } from "../shared/quick-add-address.ts";
import type { SessionUser } from "../sync/index.ts";
import { Views } from "../workspace/index.ts";
import { ControllerContext, type Services } from "./Controller.tsx";
import { Drafts } from "./drafts.ts";
import { useMadeController } from "./MadeController.tsx";
import { Toast } from "./Overlays.tsx";
import { QuickAdd } from "./QuickAdd.tsx";
import { useAccountLook } from "./Theme.tsx";
import { useToasts } from "./Toasts.tsx";
import { useNow, useSyncStatus, useWorkspaceState } from "./WorkspaceStore.tsx";

/** What the panel needs of the screen it is usually on, and there is none here. */
class NoScreen {
  /** There is nothing to go to, open, or choose. */
  static readonly nothing = (): void => undefined;

  /** No task is marked. */
  static readonly marked = (): readonly Task[] => [];
}

/** The panel alone. It says when it is done with, and when all of it is on the server. */
export function QuickAddScreen(props: {
  readonly user: SessionUser;
  readonly services: Services;
  readonly asked: AskedAdd;
}): ReactElement {
  const { user, services, asked } = props;
  const state = useWorkspaceState();
  const status = useSyncStatus();
  const now = useNow();
  const toasts = useToasts();
  const [drafts] = useState(() => Drafts.startedWith(user.id, asked));
  const [isClosed, setClosed] = useState(false);
  const { controller } = useMadeController({
    user,
    services,
    drafts,
    toasts,
    leave: NoScreen.nothing,
    stopLeaving: NoScreen.nothing,
    navigate: NoScreen.nothing,
    openTask: NoScreen.nothing,
    selectTask: NoScreen.nothing,
    aimAt: NoScreen.nothing,
    toggleMark: NoScreen.nothing,
    workOn: NoScreen.nothing,
    marked: NoScreen.marked,
  });
  useAccountLook(state, controller, status.state === "synced");
  useEffect(() => {
    document.documentElement.dataset["alone"] = "";
  }, []);
  const isSent = isClosed && status.queued === 0;
  useEffect(() => {
    if (isSent) {
      PhoneApp.tell("sent");
    }
  }, [isSent]);
  // A task needs the Inbox, which is there as soon as anything is.
  const isReady = state.project.size > 0;
  useEffect(() => {
    if (isReady) {
      PhoneApp.tell("ready");
    }
  }, [isReady]);
  return (
    <ControllerContext.Provider value={controller}>
      {isReady && !isClosed ? (
        <QuickAdd
          defaults={Views.noDefaults}
          state={state}
          now={now}
          onAdded={() => {
            PhoneApp.tell("added");
          }}
          onClose={() => {
            setClosed(true);
            PhoneApp.tell("closed");
          }}
        />
      ) : null}
      {toasts.toast === null || isClosed ? null : (
        <Toast
          key={toasts.toast.id}
          toast={{ ...toasts.toast, undo: false }}
          onUndo={NoScreen.nothing}
          onDismiss={toasts.dismiss}
        />
      )}
    </ControllerContext.Provider>
  );
}
