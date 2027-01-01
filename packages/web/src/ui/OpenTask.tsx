/** @file Which task is open beside the list, and whether as one line. */

import { useCallback, useState } from "react";

import { Routes, type ViewRef } from "../workspace/index.ts";
import { Drafts } from "./drafts.ts";
import { Phone } from "./phone.ts";
import { TaskEntries } from "./task-entries.ts";
import { useBackCloses, useOpenFromNotification } from "./ViewAddress.tsx";

/** An audit trail on a phone, where the details of a task would fill the screen over it. */
class Trails {
  /** Whether a page is one. */
  static is(page: ViewRef): boolean {
    return page.kind === "history" && Phone.isNarrow();
  }

  /** Whether the page in the address is one. */
  static isHere(): boolean {
    return Trails.is(Routes.viewOf(window.location.hash));
  }
}

/** The task that is open. */
export interface OpenTask {
  readonly openId: string | null;
  /** Whether an audit trail has come in front of the task, on a phone; then `openId` is null. */
  readonly isBehind: boolean;
  /** The task being edited as one line, until another is opened. */
  readonly asTextId: string | null;
  /** Open a task, or close the open one with null; always the same function. */
  readonly open: (taskId: string | null) => void;
  readonly setAsText: (taskId: string | null) => void;
  /** To be told once another page is in the address. */
  readonly turn: (to: ViewRef) => void;
}

/**
 * Keep which task is open. It is the one the keys act on, wherever it was opened from.
 * @param drafts - A task left with something typed in its line shows it again.
 * @param select - Told which task opens; always the same function.
 */
export function useOpenTask(
  drafts: Drafts,
  select: (taskId: string) => void,
): OpenTask {
  const [openId, setOpenId] = useState(() => TaskEntries.fromAddress());
  const [isBehind, setIsBehind] = useState(false);
  const [asTextId, setAsText] = useState<string | null>(null);
  const open = useCallback(
    (taskId: string | null) => {
      // Closed over an audit trail, it is behind that again, as with Back.
      if (taskId === null && Trails.isHere()) {
        window.history.back();
        return;
      }
      setOpenId(taskId);
      setIsBehind(false);
      const isWriting =
        taskId !== null && !Drafts.isEmpty(drafts.of(Drafts.taskKey(taskId)));
      setAsText((current) => (current === taskId || isWriting ? taskId : null));
      if (taskId !== null) {
        select(taskId);
      }
    },
    [drafts, select],
  );
  useOpenFromNotification(open);
  const show = useCallback((taskId: string | null) => {
    if (taskId === null && Trails.isHere()) {
      setIsBehind(true);
    } else {
      setOpenId(taskId);
    }
  }, []);
  useBackCloses(openId, isBehind, show);
  const turn = (to: ViewRef): void => {
    const isTrail = Trails.is(to);
    setIsBehind(isTrail);
    // Back from it is at the task's own entry. Any other way from it leads away from the task.
    if (isBehind && !isTrail && TaskEntries.current() === null) {
      setOpenId(null);
    }
  };
  return {
    openId: isBehind ? null : openId,
    isBehind: isBehind && openId !== null,
    asTextId,
    open,
    setAsText,
    turn,
  };
}
