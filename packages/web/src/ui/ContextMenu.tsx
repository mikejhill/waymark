/**
 * @file The menu that opens where a task, a place, or a section is right-clicked, or held by a
 * finger. It holds what the buttons for the same thing hold, so nothing is only found here.
 */

import type { WorkspaceState } from "@waymark/sync";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from "react";

import { CardArrows } from "./card-arrows.ts";
import { useController } from "./Controller.tsx";
import { useDismiss } from "./Dismiss.tsx";
import { FocusReturns } from "./focus-returns.ts";
import { MoreItems } from "./LaterPanes.tsx";
import { MenuTargets, type Opened, type Target } from "./menu-targets.ts";
import { SectionItems } from "./SectionHeading.tsx";
import { TaskMenu } from "./TaskMenu.tsx";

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

/** What the menu is called. */
const TITLES: Readonly<Record<Target["kind"], string>> = {
  task: "Task",
  section: "Section",
  place: "Place",
};

/** The menu's items. */
function Items(props: {
  readonly target: Target;
  readonly state: WorkspaceState;
  readonly close: () => void;
}): ReactElement | null {
  const controller = useController();
  const { target, state, close } = props;
  switch (target.kind) {
    case "task": {
      const tasks = controller.inHand(target.id);
      return <TaskMenu tasks={tasks} state={state} close={close} />;
    }
    case "section":
      return <SectionItems id={target.id} state={state} close={close} />;
    case "place":
      return <MoreItems {...MenuTargets.moreOf(state, target)} close={close} />;
  }
}

/** An open menu, kept on the screen; on a phone it comes up from the bottom. */
function Card(props: {
  readonly opened: Opened;
  readonly state: WorkspaceState;
  readonly close: () => void;
}): ReactElement {
  const { opened, state, close } = props;
  const { opener } = opened;
  const root = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  useDismiss(root, true, close);
  useLayoutEffect(() => {
    const element = card.current;
    if (element === null) {
      return;
    }
    const keep = (at: number, size: number, all: number): string =>
      `${String(Math.max(8, Math.min(at, all - size - 8)))}px`;
    const place = (): void => {
      const { offsetWidth: width, offsetHeight: height } = element;
      element.style.setProperty(
        "--x",
        keep(opened.x, width, window.innerWidth),
      );
      element.style.setProperty(
        "--y",
        keep(opened.y, height, window.innerHeight),
      );
    };
    place();
    // A choice may ask for more, such as a day, which takes more room.
    const watcher = new ResizeObserver(place);
    watcher.observe(element);
    return () => {
      watcher.disconnect();
    };
  }, [opened]);
  // The focus comes back to where it was, unless what was chosen has moved it on.
  useEffect(() => {
    const element = card.current;
    if (element === null) {
      return;
    }
    element.focus();
    const onArrow = (event: KeyboardEvent): void => {
      CardArrows.move(event, element);
    };
    element.addEventListener("keydown", onArrow);
    return () => {
      element.removeEventListener("keydown", onArrow);
      FocusReturns.soon(() => {
        if (opener instanceof HTMLElement) {
          opener.focus({ preventScroll: true });
        }
      });
    };
  }, [opener]);
  // What it is for scrolls away, or is gone with the view.
  useEffect(() => {
    const listeners = new AbortController();
    window.addEventListener("hashchange", close, listeners);
    window.addEventListener("resize", close, listeners);
    return () => {
      listeners.abort();
    };
  }, [close]);
  return (
    <div className="menu context-menu" ref={root}>
      <div
        className="menu-card"
        role="group"
        aria-label={TITLES[opened.target.kind]}
        ref={card}
        tabIndex={-1}
        style={{ "--x": "0px", "--y": "0px" }}
      >
        <Items target={opened.target} state={state} close={close} />
      </div>
    </div>
  );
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
    <Card
      key={`${String(opened.x)} ${String(opened.y)}`}
      opened={opened}
      state={props.state}
      close={close}
    />
  );
}
