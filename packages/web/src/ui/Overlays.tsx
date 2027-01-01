/** @file What lies over the page for a moment: the message, lost changes, and what holds Search and quick add. */

import { useEffect, useState, type ReactElement, type ReactNode } from "react";

import type { LostChange } from "../sync/index.ts";
import { useBackToClose } from "./BackCloses.tsx";
import { Icon } from "./Icons.tsx";
import { useSwipeAway } from "./Swipe.tsx";

/** What a message can offer to do about what it says. */
export type Offer = "undo" | "redo";

/** A message, and what its button does if it has one. */
export interface ToastMessage {
  readonly id: number;
  readonly text: string;
  readonly offer: Offer | undefined;
}

/** The toast; goes after six seconds, or at once when it is closed or swiped away (P4: undo instead of confirm). */
export function Toast(props: {
  readonly toast: ToastMessage;
  readonly onTake: (offer: Offer) => void;
  readonly onDismiss: () => void;
}): ReactElement {
  const { toast, onDismiss, onTake } = props;
  const { offer } = toast;
  const swipe = useSwipeAway(onDismiss);
  useEffect(() => {
    const handle = setTimeout(onDismiss, 6_000);
    return () => {
      clearTimeout(handle);
    };
  }, [toast.id, onDismiss]);
  return (
    <div className="toast" role="status" aria-live="polite" {...swipe}>
      <span>{toast.text}</span>
      {offer === undefined ? null : (
        <button
          type="button"
          className="quiet"
          onClick={(event) => {
            // Redo comes where Undo was, and the second press of a quick two is not meant for it.
            if (event.detail < 2) {
              onTake(offer);
            }
          }}
        >
          {offer === "undo" ? "Undo" : "Redo"}
        </button>
      )}
      <button
        type="button"
        className="icon-button toast-close"
        aria-label="Dismiss Message"
        title="Dismiss"
        onClick={onDismiss}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

/** Changes the server did not take, in their own words, until the user has seen them (P3). */
export function LostNotice(props: {
  readonly lost: readonly LostChange[];
  readonly onDismiss: () => void;
}): ReactElement | null {
  const { lost } = props;
  if (lost.length === 0) {
    return null;
  }
  return (
    <section className="lost" role="alert" aria-label="Changes Not Saved">
      <h2>Changes Not Saved</h2>
      <ul>
        {lost.map((change) => (
          <li key={change.id}>
            {change.text === "" ? null : <strong>{change.text}</strong>}
            <span>{change.reason}</span>
          </li>
        ))}
      </ul>
      <button type="button" className="plain" onClick={props.onDismiss}>
        Dismiss
      </button>
    </section>
  );
}

/** The bar at the bottom of a phone, which stays in sight under the panel for a new task. */
class BarBelow {
  /** What of the bar a press beside that panel is on, as the page under it takes no presses itself. */
  static tabAt(
    overlay: HTMLElement,
    { clientX, clientY }: { clientX: number; clientY: number },
  ): HTMLElement | undefined {
    // An open task covers the bar too.
    return overlay.querySelector(":scope > .quick-add") === null ||
      document.querySelector(".panel") !== null
      ? undefined
      : [...document.querySelectorAll<HTMLElement>(".tab-bar .tab")].find(
          (tab) => {
            const { left, right, top, bottom } = tab.getBoundingClientRect();
            return (
              clientX >= left &&
              clientX < right &&
              clientY >= top &&
              clientY < bottom
            );
          },
        );
  }
}

/** Holds a panel over the page, which stays in view; pressing outside the panel closes it. */
export function Overlay(props: {
  readonly onClose: () => void;
  readonly children: ReactNode;
}): ReactElement {
  const { onClose } = props;
  useBackToClose(true, onClose);
  // Wherever the focus is; a list of names offered in the panel takes the key first.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !event.isComposing
      ) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);
  // Read before the panel takes the focus, to give it back afterwards.
  const [before] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      if (before instanceof HTMLElement) {
        before.focus({ preventScroll: true });
      }
    },
    [before],
  );
  return (
    <div
      className="overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (
          event.target === event.currentTarget &&
          BarBelow.tabAt(event.currentTarget, event) === undefined
        ) {
          onClose();
        }
      }}
      onClick={(event) => {
        const tab =
          event.target === event.currentTarget
            ? BarBelow.tabAt(event.currentTarget, event)
            : undefined;
        if (tab !== undefined) {
          // What is typed is kept, and the bar does what it says.
          onClose();
          setTimeout(() => {
            tab.click();
          });
        }
      }}
    >
      {props.children}
    </div>
  );
}
