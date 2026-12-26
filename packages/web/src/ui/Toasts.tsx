/** @file The message at the bottom of the screen. */

import { useCallback, useMemo, useRef, useState } from "react";

import type { ToastMessage } from "./Overlays.tsx";

/** The message, and what changes it; the functions are always the same ones. */
export interface Toasts {
  readonly toast: ToastMessage | null;
  readonly notify: (text: string, undo?: boolean) => void;
  readonly dismiss: () => void;
  /** Take back an offer to undo, once undoing would take back something else. */
  readonly withdrawUndo: () => void;
}

/** Keep the message to show. */
export function useToasts(): Toasts {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  // Each message has its own, also right after another: its time and its swipe start afresh.
  const lastId = useRef(0);
  const notify = useCallback((text: string, undo = false) => {
    lastId.current += 1;
    setToast({ id: lastId.current, text, undo });
  }, []);
  const dismiss = useCallback(() => {
    setToast(null);
  }, []);
  const withdrawUndo = useCallback(() => {
    setToast((shown) => (shown?.undo === true ? null : shown));
  }, []);
  return useMemo(
    () => ({ toast, notify, dismiss, withdrawUndo }),
    [toast, notify, dismiss, withdrawUndo],
  );
}
