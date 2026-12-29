/** @file The keyboard map at work (P5). */

import { useEffect, useMemo, useRef } from "react";

import { KeyEvents } from "./key-events.ts";
import type { KeyScope } from "./key-targets.ts";
import { PageKeys } from "./page-keys.ts";
import type { Pointing } from "./Pointing.tsx";
import {
  ShortcutActions,
  type ShellActions,
  type ShortcutHandlers,
} from "./shortcut-actions.ts";

/** One handler per shortcut, for the list as it is drawn. */
export function useShortcutActions(
  scope: KeyScope,
  shell: ShellActions,
): ShortcutHandlers {
  const { pointing, view, stops, visible, selected, marked } = scope;
  const { clearMarks, controller, openId, setAsText } = scope;
  return useMemo(
    () =>
      new ShortcutActions(
        {
          pointing,
          view,
          stops,
          visible,
          selected,
          marked,
          clearMarks,
          controller,
          openId,
          setAsText,
        },
        shell,
      ).all(),
    [
      pointing,
      view,
      stops,
      visible,
      selected,
      marked,
      clearMarks,
      controller,
      openId,
      setAsText,
      shell,
    ],
  );
}

/**
 * Do what the keys pressed on the page ask for.
 * @param handlers - What each shortcut does.
 * @param pointing - The pointer, for the task a key is for.
 * @param paused - Whether something is open over the page, which has the keys.
 */
export function useKeyboard(
  handlers: ShortcutHandlers,
  pointing: Pointing,
  paused: boolean,
): void {
  // The g prefix must survive re-renders between the two key presses.
  const afterG = useRef(false);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (paused) {
        return;
      }
      PageKeys.scroll(event);
      const action = KeyEvents.actionOf(event, afterG.current, pointing);
      afterG.current = !afterG.current && KeyEvents.isPrefix(event);
      if (action !== null) {
        event.preventDefault();
        if (!KeyEvents.isRepeated(event, action)) {
          handlers[action]();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [handlers, paused, pointing]);
}
