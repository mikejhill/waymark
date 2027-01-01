/** @file Which task is open beside the list, and whether as one line. */

import { useCallback, useState } from "react";

import { Drafts } from "./drafts.ts";
import { TaskEntries } from "./task-entries.ts";
import { useBackCloses, useOpenFromNotification } from "./ViewAddress.tsx";

/** The task that is open. */
export interface OpenTask {
  readonly openId: string | null;
  /** The task being edited as one line, until another is opened. */
  readonly asTextId: string | null;
  /** Open a task, or close the open one with null; always the same function. */
  readonly open: (taskId: string | null) => void;
  readonly setAsText: (taskId: string | null) => void;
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
  const [asTextId, setAsText] = useState<string | null>(null);
  const open = useCallback(
    (taskId: string | null) => {
      setOpenId(taskId);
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
  useBackCloses(openId, setOpenId);
  return { openId, asTextId, open, setAsText };
}
