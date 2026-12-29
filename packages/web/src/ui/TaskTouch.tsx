/** @file A finger on a task: a swipe to either side does what the account chose, and a long press selects. */

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
} from "react";

/** Which way a task was swiped. */
export type SwipeSide = "right" | "left";

/** What a row needs from the hook, and what it says about the finger. */
export interface TaskTouch {
  /** Spread on the row. */
  readonly rowProps: {
    readonly style: CSSProperties | undefined;
    readonly "data-swipe-side": SwipeSide | undefined;
    readonly onPointerDown: (event: PointerEvent) => void;
    readonly onPointerMove: (event: PointerEvent) => void;
    readonly onPointerUp: (event: PointerEvent) => void;
    readonly onPointerCancel: (event: PointerEvent) => void;
    readonly onContextMenu: (event: MouseEvent) => void;
  };
  /** How far the row is pulled, 0 when it is not. */
  readonly offset: number;
  /** Whether letting go now does the action. */
  readonly armed: boolean;
  /** Whether a click belongs to the swipe or hold just ended and is not a tap. */
  readonly takesClick: (event: MouseEvent) => boolean;
  /** Whether a click came from a finger or a pen; one from a key or a mouse did not. */
  readonly byTouch: (event: MouseEvent) => boolean;
}

/** What the finger is doing. */
interface Press {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  /** Set once it is clear: a swipe, a scroll, or held. */
  mode: "pending" | "swipe" | "scroll" | "held";
}

/** Tells a tap, a swipe, a hold, and a scroll apart. */
class TouchMoves {
  /** How far a finger moves before it is a swipe or a scroll rather than a press. */
  static readonly #moveStarts = 10;
  /** How far a swipe goes before letting go does its action. */
  static readonly swipeDoes = 80;
  /** How long a finger rests on a task before the task is selected. */
  static readonly holdMs = 450;
  /** How long after a swipe or hold ends its own click can come. */
  static readonly clickFollowsMs = 600;

  /** Whether a click was made with a pointer at all; one made with a key has no count. */
  static byPointer(event: MouseEvent): boolean {
    return event.detail > 0;
  }

  /** Once a finger has moved far enough, whether it swipes or scrolls; until then, pending. */
  static modeOf(dx: number, dy: number): Press["mode"] {
    if (
      Math.abs(dx) < TouchMoves.#moveStarts &&
      Math.abs(dy) < TouchMoves.#moveStarts
    ) {
      return "pending";
    }
    return Math.abs(dx) > Math.abs(dy) ? "swipe" : "scroll";
  }
}

/** The click that can come when a finger that held a task lets go. */
class HeldClick {
  /** Keep it from what has come up under the finger since, such as the bar for selected tasks. */
  static swallow(): void {
    const done = new AbortController();
    const early = { capture: true, signal: done.signal };
    window.addEventListener(
      "click",
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        done.abort();
      },
      early,
    );
    // The next press is meant for what is there, and so is a click that comes much later.
    window.addEventListener(
      "pointerdown",
      () => {
        done.abort();
      },
      early,
    );
    window.addEventListener(
      "pointerup",
      () => {
        window.setTimeout(() => {
          done.abort();
        }, TouchMoves.clickFollowsMs);
      },
      early,
    );
  }
}

/**
 * Follow a finger on a task row. A mouse is left alone: it has its own ways.
 * @param can - Whether a swipe that way does anything; one that does not stays put.
 * @param onSwipe - Called when a swipe is let go past {@link SWIPE_DOES}.
 * @param onHold - Called when a finger rests on the row without moving.
 */
export function useTaskTouch(
  can: (side: SwipeSide) => boolean,
  onSwipe: (side: SwipeSide) => void,
  onHold: () => void,
): TaskTouch {
  const press = useRef<Press | null>(null);
  const timer = useRef<number | null>(null);
  // When the swipe or hold that owns the next click ended; null when there is none.
  const swallow = useRef<number | null>(null);
  const touch = useRef(false);
  const [offset, setOffset] = useState(0);
  const stopTimer = (): void => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };
  useEffect(() => stopTimer, []);
  const end = (): void => {
    stopTimer();
    press.current = null;
    setOffset(0);
  };
  const side: SwipeSide | undefined =
    offset > 0 ? "right" : offset < 0 ? "left" : undefined;
  return {
    rowProps: {
      style:
        offset === 0
          ? undefined
          : {
              "--swipe": `${String(offset)}px`,
              "--swipe-width": `${String(Math.abs(offset))}px`,
            },
      "data-swipe-side": side,
      onPointerDown: (event) => {
        // A second finger does not change what the first one is doing.
        if (press.current !== null) {
          return;
        }
        touch.current = event.pointerType !== "mouse";
        swallow.current = null;
        if (!touch.current) {
          return;
        }
        press.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          mode: "pending",
        };
        timer.current = window.setTimeout(() => {
          timer.current = null;
          const held = press.current;
          if (held?.mode !== "pending") {
            return;
          }
          held.mode = "held";
          swallow.current = Number.POSITIVE_INFINITY;
          HeldClick.swallow();
          onHold();
        }, TouchMoves.holdMs);
      },
      onPointerMove: (event) => {
        const held = press.current;
        if (held?.id !== event.pointerId) {
          return;
        }
        const dx = event.clientX - held.x;
        if (held.mode === "pending") {
          const mode = TouchMoves.modeOf(dx, event.clientY - held.y);
          if (mode !== "pending") {
            stopTimer();
          }
          if (mode === "swipe") {
            // From here the finger belongs to the row, not to a button on it.
            event.currentTarget.setPointerCapture(event.pointerId);
            swallow.current = Number.POSITIVE_INFINITY;
          }
          held.mode = mode;
        }
        if (held.mode === "swipe") {
          setOffset(can(dx > 0 ? "right" : "left") ? dx : 0);
        }
      },
      onPointerUp: (event) => {
        const held = press.current;
        // A second finger does not end what the first one is doing.
        if (held?.id !== event.pointerId) {
          return;
        }
        const dx = event.clientX - held.x;
        const swiped =
          held.mode === "swipe" && Math.abs(dx) >= TouchMoves.swipeDoes;
        if (swallow.current !== null) {
          swallow.current = performance.now();
        }
        end();
        if (swiped) {
          const way: SwipeSide = dx > 0 ? "right" : "left";
          if (can(way)) {
            onSwipe(way);
          }
        }
      },
      onPointerCancel: (event) => {
        if (press.current?.id === event.pointerId) {
          swallow.current = null;
          end();
        }
      },
      onContextMenu: (event) => {
        // A long press selects; it does not also open the browser's menu.
        if (press.current !== null) {
          event.preventDefault();
        }
      },
    },
    offset,
    armed: Math.abs(offset) >= TouchMoves.swipeDoes,
    takesClick: (event) => {
      const ended = swallow.current;
      swallow.current = null;
      return (
        ended !== null &&
        TouchMoves.byPointer(event) &&
        performance.now() - ended < TouchMoves.clickFollowsMs
      );
    },
    byTouch: (event) => {
      if (!TouchMoves.byPointer(event)) {
        return false;
      }
      const { nativeEvent } = event;
      // Most browsers say which pointer clicked; the others are known by the last press.
      return nativeEvent instanceof window.PointerEvent &&
        nativeEvent.pointerType !== ""
        ? nativeEvent.pointerType !== "mouse"
        : touch.current;
    },
  };
}
