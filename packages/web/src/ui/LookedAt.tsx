/** @file Knows when someone comes back to the page, as from another window or after the phone slept. */

import { useEffect, useRef } from "react";

/**
 * Do something whenever someone looks at the page again.
 * @param onLook - What to do. The latest one counts.
 */
export function useLookedAt(onLook: () => void): void {
  const latest = useRef(onLook);
  useEffect(() => {
    latest.current = onLook;
  });
  useEffect(() => {
    const look = (): void => {
      if (!document.hidden) {
        latest.current();
      }
    };
    document.addEventListener("visibilitychange", look);
    window.addEventListener("focus", look);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("focus", look);
    };
  }, []);
}
