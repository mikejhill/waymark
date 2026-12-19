/** @file Small overlays: the undo toast and the shortcuts dialog. */

import { useEffect, type ReactElement, type ReactNode } from "react";

import type { LostChange } from "../sync/index.js";
import { SHORTCUTS } from "../workspace/index.js";
import { useFocusOnMount } from "./focus.js";

/** A message with an optional Undo button. */
export interface ToastMessage {
  readonly id: number;
  readonly text: string;
  readonly undo: boolean;
}

/** The toast; hides itself after six seconds (P4: undo instead of confirm). */
export function Toast(props: {
  readonly toast: ToastMessage;
  readonly onUndo: () => void;
  readonly onDismiss: () => void;
}): ReactElement {
  const { onDismiss } = props;
  useEffect(() => {
    const handle = setTimeout(onDismiss, 6_000);
    return () => {
      clearTimeout(handle);
    };
  }, [props.toast.id, onDismiss]);
  return (
    <div className="toast" role="status" aria-live="polite">
      <span>{props.toast.text}</span>
      {props.toast.undo ? (
        <button type="button" className="quiet" onClick={props.onUndo}>
          Undo
        </button>
      ) : null}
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
    <section className="lost" role="alert" aria-label="Changes Not Kept">
      <h2>Changes Not Kept</h2>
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

/** The keyboard shortcuts dialog. */
export function ShortcutsDialog(props: {
  readonly onClose: () => void;
}): ReactElement {
  const close = useFocusOnMount<HTMLButtonElement>();
  const { onClose } = props;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);
  return (
    <Backdrop onClose={props.onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts"
      >
        <h2>Keyboard Shortcuts</h2>
        <table>
          <tbody>
            {SHORTCUTS.map((shortcut) => (
              <tr key={shortcut.keys}>
                <td>
                  <kbd>{shortcut.keys}</kbd>
                </td>
                <td>{shortcut.description}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="dialog-actions">
          <button
            ref={close}
            type="button"
            className="plain"
            onClick={props.onClose}
          >
            Close
          </button>
        </div>
      </div>
    </Backdrop>
  );
}

/** A dimmed backdrop; pressing on it, outside its content, closes the overlay. */
export function Backdrop(props: {
  readonly onClose: () => void;
  readonly children: ReactNode;
}): ReactElement {
  return (
    <div
      className="overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          props.onClose();
        }
      }}
    >
      {props.children}
    </div>
  );
}
