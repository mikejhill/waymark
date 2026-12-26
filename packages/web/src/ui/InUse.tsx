/** @file Whether something on the page is in use: what shows only meanwhile goes without moving what is being pressed. */

import { useEffect, useRef, useState, type RefObject } from "react";

/** How long after the focus left before what was shown for it goes. */
const LINGER_MS = 120;

/**
 * Whether the focus is in an element. It stays so until a press elsewhere is over, as the page
 * would otherwise move under the pointer and the press would land on nothing.
 * @param root - The element.
 * @param onLeave - Called once the element is no longer in use.
 */
export function useInUse(
  root: RefObject<HTMLElement | null>,
  onLeave?: () => void,
): boolean {
  const [inUse, setInUse] = useState(false);
  const left = useRef(onLeave);
  useEffect(() => {
    left.current = onLeave;
  });
  useEffect(() => {
    const element = root.current;
    let pressed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (): void => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (pressed) {
          settle();
        } else if (element?.contains(document.activeElement) === false) {
          setInUse(false);
          left.current?.();
        }
      }, LINGER_MS);
    };
    const onFocus = (): void => {
      clearTimeout(timer);
      setInUse(true);
    };
    const onPress = (): void => {
      pressed = true;
    };
    const onRelease = (): void => {
      pressed = false;
    };
    // It may have had the focus before this ran.
    if (element?.contains(document.activeElement) === true) {
      onFocus();
    }
    element?.addEventListener("focusin", onFocus);
    element?.addEventListener("focusout", settle);
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("pointerup", onRelease, true);
    window.addEventListener("pointercancel", onRelease, true);
    return () => {
      clearTimeout(timer);
      element?.removeEventListener("focusin", onFocus);
      element?.removeEventListener("focusout", settle);
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("pointerup", onRelease, true);
      window.removeEventListener("pointercancel", onRelease, true);
    };
  }, [root]);
  return inUse;
}
