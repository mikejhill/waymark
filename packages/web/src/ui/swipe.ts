/** @file Swiping a message away with a finger or a pen. */

import { useRef, useState, type CSSProperties, type PointerEvent } from "react";

/** How far a finger moves before it is a swipe rather than a press. */
const SWIPE_STARTS = 10;

/** How far it has to go to send the message away. */
const SWIPE_ENDS = 72;

/** What an element needs so that it can be swiped away. */
export interface SwipeProps {
  readonly style: CSSProperties | undefined;
  readonly onPointerDown: (event: PointerEvent) => void;
  readonly onPointerMove: (event: PointerEvent) => void;
  readonly onPointerUp: (event: PointerEvent) => void;
  readonly onPointerCancel: (event: PointerEvent) => void;
}

/**
 * Let an element be swiped away to either side; a mouse has its Close button instead.
 *
 * The component that calls this needs a key of its own for each message, or the next one takes over
 * the movement of the last. The element also needs `touch-action: pan-y`, or the browser takes the movement for itself.
 */
export function useSwipeAway(onAway: () => void): SwipeProps {
  const start = useRef<{ id: number; x: number } | null>(null);
  const [offset, setOffset] = useState(0);
  const end = (): void => {
    start.current = null;
    setOffset(0);
  };
  return {
    style:
      offset === 0
        ? undefined
        : {
            transform: `translateX(${String(offset)}px)`,
            opacity: Math.max(0.2, 1 - Math.abs(offset) / (SWIPE_ENDS * 2)),
          },
    onPointerDown: (event) => {
      if (event.pointerType !== "mouse" && start.current === null) {
        start.current = { id: event.pointerId, x: event.clientX };
      }
    },
    onPointerMove: (event) => {
      if (start.current?.id !== event.pointerId) {
        return;
      }
      const moved = event.clientX - start.current.x;
      if (offset === 0 && Math.abs(moved) < SWIPE_STARTS) {
        return;
      }
      // From here the press belongs to the message, not to a button on it.
      event.currentTarget.setPointerCapture(event.pointerId);
      setOffset(moved);
    },
    onPointerUp: (event) => {
      // A second finger does not end what the first one is doing.
      if (start.current?.id !== event.pointerId) {
        return;
      }
      const away = Math.abs(event.clientX - start.current.x) >= SWIPE_ENDS;
      end();
      if (away) {
        onAway();
      }
    },
    onPointerCancel: (event) => {
      if (start.current?.id === event.pointerId) {
        end();
      }
    },
  };
}
