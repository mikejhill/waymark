/**
 * @file The menu that opens where a task, a place, or a section is right-clicked, or held by a
 * finger. It holds what the buttons for the same thing hold, so nothing is only found here.
 */

import type { WorkspaceState } from "@waymark/sync";
import { useCallback, useEffect, useState, type ReactElement } from "react";

import { OpenMenu } from "./LaterParts.tsx";
import { MenuTargets, type Opened } from "./menu-targets.ts";

/** How long a finger rests on something before its menu opens. */
const HOLD_MS = 450;

/** How far a finger may stray and still be held. */
const STRAY = 10;

/** How long after a hold its own click can come. */
const CLICK_FOLLOWS_MS = 600;

/** Listen for right clicks and for fingers held on a place or a section; a task held is selected instead. */
function useAsked(open: (opened: Opened) => void): void {
  useEffect(() => {
    let timer: number | undefined;
    let press: { x: number; y: number; touch: boolean } | null = null;
    // When the hold that owns the next click began; null when there is none.
    let heldAt: number | null = null;
    const stop = (): void => {
      window.clearTimeout(timer);
    };
    const onContextMenu = (event: MouseEvent): void => {
      if (MenuTargets.isOnMenu(event.target)) {
        // The Menu key asks twice: as a key, which opened this one, and then as a right click on it.
        event.preventDefault();
        return;
      }
      const target = MenuTargets.targetAt(event.target);
      if (event.defaultPrevented || event.shiftKey || target === null) {
        return;
      }
      event.preventDefault();
      // A finger has its own timer, on every kind of phone; a button that asks has none.
      if (press?.touch !== true || !event.isTrusted) {
        open({ target, ...MenuTargets.pointOf(event) });
      }
    };
    const onDown = (event: PointerEvent): void => {
      stop();
      heldAt = null;
      const { clientX: x, clientY: y } = event;
      press = { x, y, touch: event.pointerType !== "mouse" };
      const target = press.touch ? MenuTargets.targetAt(event.target) : null;
      if (target !== null && target.kind !== "task") {
        timer = window.setTimeout(() => {
          heldAt = Number.POSITIVE_INFINITY;
          open({ target, x, y });
        }, HOLD_MS);
      }
    };
    const onMove = (event: PointerEvent): void => {
      if (
        press !== null &&
        Math.hypot(event.clientX - press.x, event.clientY - press.y) > STRAY
      ) {
        stop();
      }
    };
    const onUp = (): void => {
      stop();
      heldAt = heldAt === null ? null : performance.now();
    };
    // Letting go after a hold is not a press: it takes no focus from the menu, and follows no link.
    const onRelease = (event: MouseEvent): void => {
      if (heldAt !== null && performance.now() - heldAt < CLICK_FOLLOWS_MS) {
        event.preventDefault();
        event.stopPropagation();
      }
      if (event.type === "click") {
        heldAt = null;
      }
    };
    // A key can ask for the menu after a touch.
    const onKeyDown = (): void => {
      press = null;
    };
    // A held link would be dragged off by the finger that opens its menu.
    const onDragStart = (event: DragEvent): void => {
      if (press?.touch === true) {
        event.preventDefault();
      }
    };
    const listeners = new AbortController();
    const early = { capture: true, signal: listeners.signal };
    window.addEventListener("contextmenu", onContextMenu, listeners);
    window.addEventListener("pointerdown", onDown, early);
    window.addEventListener("pointermove", onMove, early);
    window.addEventListener("pointerup", onUp, early);
    window.addEventListener("pointercancel", stop, early);
    window.addEventListener("mousedown", onRelease, early);
    window.addEventListener("click", onRelease, early);
    window.addEventListener("keydown", onKeyDown, early);
    window.addEventListener("dragstart", onDragStart, early);
    return () => {
      stop();
      listeners.abort();
    };
  }, [open]);
}

/** The menu of whatever is right-clicked or held; one for the whole page. */
export function ContextMenu(props: {
  readonly state: WorkspaceState;
}): ReactElement | null {
  const [opened, setOpened] = useState<Opened | null>(null);
  const close = useCallback(() => {
    setOpened(null);
  }, []);
  const open = useCallback((next: Opened) => {
    const focused = document.activeElement;
    setOpened((current) => ({
      ...next,
      // One menu after another goes back to where the first was asked for.
      opener:
        current !== null && focused?.closest(".context-menu") !== null
          ? current.opener
          : focused,
    }));
  }, []);
  useAsked(open);
  return opened === null ||
    !MenuTargets.hasItems(props.state, opened) ? null : (
    <OpenMenu
      key={`${String(opened.x)} ${String(opened.y)}`}
      opened={opened}
      state={props.state}
      close={close}
    />
  );
}
