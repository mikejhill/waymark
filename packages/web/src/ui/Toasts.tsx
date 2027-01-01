/** @file The message at the bottom of the screen. */

import { useCallback, useMemo, useRef, useState } from "react";

import type { Offer, ToastMessage } from "./Overlays.tsx";

/** The message, and what changes it; the functions are always the same ones. */
export interface Toasts {
  readonly toast: ToastMessage | null;
  readonly notify: (text: string, offer?: Offer) => void;
  readonly dismiss: () => void;
  /** Take back an offer to undo or redo, once that would be about something else. */
  readonly withdrawOffer: () => void;
}

/** Keep the message to show. */
export function useToasts(): Toasts {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  // Each message has its own, also right after another: its time and its swipe start afresh.
  const lastId = useRef(0);
  const notify = useCallback((text: string, offer?: Offer) => {
    lastId.current += 1;
    setToast({ id: lastId.current, text, offer });
  }, []);
  const dismiss = useCallback(() => {
    setToast(null);
  }, []);
  const withdrawOffer = useCallback(() => {
    setToast((shown) => (shown?.offer === undefined ? shown : null));
  }, []);
  return useMemo(
    () => ({ toast, notify, dismiss, withdrawOffer }),
    [toast, notify, dismiss, withdrawOffer],
  );
}
