/** @file Going on with a new task that was left unfinished: its line opens again where it was typed. */

import { useEffect, useRef } from "react";

import { useController } from "./Controller.tsx";

/**
 * Open a line when its unfinished task is to be continued.
 * @param isOwn - Whether a line kept under this key belongs here.
 * @param open - Opens it.
 */
export function useContinued(
  isOwn: (key: string) => boolean,
  open: (key: string) => void,
): void {
  const { drafts } = useController();
  const latest = useRef({ isOwn, open });
  useEffect(() => {
    latest.current = { isOwn, open };
  });
  useEffect(() => {
    const look = (): void => {
      const key = drafts.takeAsked(latest.current.isOwn);
      if (key !== null) {
        latest.current.open(key);
      }
    };
    look();
    return drafts.subscribeAsked(look);
  }, [drafts]);
}
