/** @file Back closes what is open over the page, as people expect of a phone. */

import { useEffect, useRef } from "react";

import { BackEntries } from "./back-entries.ts";

/**
 * Close something with Back while it is open, and stay on the page.
 * @param isOpen - Whether it is open now.
 * @param close - Closes it.
 */
export function useBackToClose(isOpen: boolean, close: () => void): void {
  const latest = useRef(close);
  useEffect(() => {
    latest.current = close;
  });
  useEffect(
    () =>
      isOpen
        ? BackEntries.add(() => {
            latest.current();
          })
        : undefined,
    [isOpen],
  );
}
