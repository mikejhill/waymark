/** @file A context menu once it is open: where it stands, and what it holds. */

import type { WorkspaceState } from "@waymark/sync";
import { useEffect, useLayoutEffect, useRef, type ReactElement } from "react";

import { useBackToClose } from "./BackCloses.tsx";
import { CardArrows } from "./card-arrows.ts";
import { useController } from "./Controller.tsx";
import { useDismiss } from "./Dismiss.tsx";
import { FocusReturns } from "./focus-returns.ts";
import { MoreItems } from "./LaterPanes.tsx";
import { MenuTargets, type Opened, type Target } from "./menu-targets.ts";
import { Phone } from "./phone.ts";
import { SectionItems } from "./SectionItems.tsx";
import { TaskMenu } from "./TaskMenu.tsx";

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
export function OpenMenu(props: {
  readonly opened: Opened;
  readonly state: WorkspaceState;
  readonly close: () => void;
}): ReactElement {
  const { opened, state, close } = props;
  const { opener } = opened;
  const root = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  useDismiss(root, true, close);
  useBackToClose(Phone.isNarrow(), close);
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
    // Its choices can come later, or ask for more, such as a day, which takes more room.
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
