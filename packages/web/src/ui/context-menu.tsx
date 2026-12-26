/**
 * @file The menu that opens where a task, a place, or a section is right-clicked, or held by a
 * finger. It holds what the buttons for the same thing hold, so nothing is only found here.
 */

import type { Project } from "@waymark/core";
import { WorkspaceStates, type WorkspaceState } from "@waymark/sync";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
} from "react";

import { viewOf, type ViewRef } from "../workspace/index.ts";
import { moveInCard } from "./arrows.ts";
import { useController } from "./controller.ts";
import { useDismiss } from "./dismiss.ts";
import { hasMore, MoreItems, type MoreProps } from "./more-items.tsx";
import { SectionItems } from "./section-heading.tsx";
import { TaskMenu } from "./task-menu.tsx";

/** What a menu is for. */
type Target =
  | { readonly kind: "task"; readonly id: string }
  | { readonly kind: "section"; readonly id: string }
  | {
      readonly kind: "place";
      readonly viewRef: ViewRef;
      readonly labelId: string | undefined;
    };

/** A menu that is open, and where. */
interface Opened {
  readonly target: Target;
  readonly x: number;
  readonly y: number;
  /** What had the focus before, to have it again after. */
  readonly opener?: Element | null | undefined;
}

/** How long a finger rests on something before its menu opens. */
const HOLD_MS = 450;

/** How far a finger may stray and still be held. */
const STRAY = 10;

/** How long after a hold its own click can come. */
const CLICK_FOLLOWS_MS = 600;

/** The place a row in a list of places is for, also from its buttons. */
function placeAt(element: Element): Target | null {
  const link = element
    .closest(".place-row, .team-heading, .group-heading, .table-group")
    ?.querySelector(":scope > a, th > a");
  return link === null || link === undefined
    ? null
    : {
        kind: "place",
        viewRef: viewOf(link.getAttribute("href") ?? ""),
        labelId:
          link.closest<HTMLElement>("[data-label]")?.dataset["label"] ??
          undefined,
      };
}

/** What is under the pointer that has a menu; null leaves the browser its own, as in a text field. */
function targetAt(at: EventTarget | null): Target | null {
  if (
    !(at instanceof Element) ||
    at.closest("input, textarea, select, .menu-card, [contenteditable]") !==
      null
  ) {
    return null;
  }
  const task = at.closest<HTMLElement>("[data-task-id]")?.dataset["taskId"];
  if (task !== undefined) {
    return { kind: "task", id: task };
  }
  const section = at.closest<HTMLElement>("[data-section]")?.dataset["section"];
  return section === undefined ? placeAt(at) : { kind: "section", id: section };
}

/** Whether something is part of an open menu of this kind, and not a field in it. */
function isOnMenu(at: EventTarget | null): boolean {
  return (
    at instanceof Element &&
    at.closest(".context-menu") !== null &&
    at.closest("input") === null
  );
}

/** Where a menu opens: at the pointer, or under what has the focus when a key asked for it. */
function pointOf(event: MouseEvent): { x: number; y: number } {
  if (
    event.clientX !== 0 ||
    event.clientY !== 0 ||
    !(event.target instanceof Element)
  ) {
    return { x: event.clientX, y: event.clientY };
  }
  const box = event.target.getBoundingClientRect();
  return { x: box.left, y: box.bottom };
}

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
      if (isOnMenu(event.target)) {
        // The Menu key asks twice: as a key, which opened this one, and then as a right click on it.
        event.preventDefault();
        return;
      }
      const target = targetAt(event.target);
      if (event.defaultPrevented || event.shiftKey || target === null) {
        return;
      }
      event.preventDefault();
      // A finger has its own timer, on every kind of phone; a button that asks has none.
      if (press?.touch !== true || !event.isTrusted) {
        open({ target, ...pointOf(event) });
      }
    };
    const onDown = (event: PointerEvent): void => {
      stop();
      heldAt = null;
      const { clientX: x, clientY: y } = event;
      press = { x, y, touch: event.pointerType !== "mouse" };
      const target = press.touch ? targetAt(event.target) : null;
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

/** The project a view lists, if it lists one. */
function projectOf(state: WorkspaceState, ref: ViewRef): Project | null {
  if (ref.kind === "project") {
    return state.project.get(ref.id) ?? null;
  }
  return ref.kind === "builtin" && ref.id === "inbox"
    ? (WorkspaceStates.inboxOf(state) ?? null)
    : null;
}

/** What a place's menu is about. */
function moreOf(
  state: WorkspaceState,
  target: Extract<Target, { kind: "place" }>,
): MoreProps {
  const { viewRef, labelId } = target;
  return { state, viewRef, labelId, project: projectOf(state, viewRef) };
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
      return <MoreItems {...moreOf(state, target)} close={close} />;
  }
}

/** Move through a menu's items with the arrows. */
function onArrow(this: HTMLElement, event: KeyboardEvent): void {
  moveInCard(event, this);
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
    const { offsetWidth: width, offsetHeight: height } = element;
    const keep = (at: number, size: number, all: number): string =>
      `${String(Math.max(8, Math.min(at, all - size - 8)))}px`;
    element.style.setProperty("--x", keep(opened.x, width, window.innerWidth));
    element.style.setProperty(
      "--y",
      keep(opened.y, height, window.innerHeight),
    );
  }, [opened]);
  // The focus comes back to where it was, unless what was chosen has moved it on.
  useEffect(() => {
    const element = card.current;
    element?.focus();
    element?.addEventListener("keydown", onArrow);
    return () => {
      element?.removeEventListener("keydown", onArrow);
      setTimeout(() => {
        if (
          document.activeElement === document.body &&
          opener instanceof HTMLElement
        ) {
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
        style={{ "--x": "0px", "--y": "0px" } as CSSProperties}
      >
        <Items target={opened.target} state={state} close={close} />
      </div>
    </div>
  );
}

/** Whether there is anything to put in the menu. */
function hasItems(state: WorkspaceState, { target }: Opened): boolean {
  switch (target.kind) {
    case "task":
      return state.task.has(target.id);
    case "section":
      return state.section.has(target.id);
    case "place":
      return hasMore(moreOf(state, target));
  }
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
  return opened === null || !hasItems(props.state, opened) ? null : (
    <Card
      key={`${String(opened.x)} ${String(opened.y)}`}
      opened={opened}
      state={props.state}
      close={close}
    />
  );
}
