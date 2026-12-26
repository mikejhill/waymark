/** @file Focus an element when it first appears, without the autoFocus attribute. */

import { useEffect, useRef, type RefObject } from "react";

/** A ref that focuses its element once, after mount. */
export function useFocusOnMount<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return ref;
}

/** The same for a field that is one way of several to answer: a finger does not want the keyboard over the others. */
export function useFocusForKeys<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) {
      ref.current?.focus();
    }
  }, []);
  return ref;
}
