/** @file The question before something that is hard to undo, over everything else until it is answered. */

import { useId, useLayoutEffect, useRef, type ReactElement } from "react";

import { useBackToClose } from "./BackCloses.tsx";

/**
 * The question, with its two answers. The browser keeps the focus in it, and gives it back to where it
 * was. Escape, Back, and a press beside it are a no.
 */
export function ConfirmDialog(props: {
  /** What would happen to what, as "Delete Garden?". */
  readonly question: string;
  /** What else that does, if there is anything to say. */
  readonly effect?: string | null;
  /** What the button that does it says. */
  readonly verb: string;
  readonly onCancel: () => void;
  /** @param byKeys - Whether the answer came from the keyboard. */
  readonly onConfirm: (byKeys: boolean) => void;
}): ReactElement {
  const { question, effect = null, verb, onCancel, onConfirm } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const answer = useRef<HTMLButtonElement>(null);
  const id = useId();
  useBackToClose(true, onCancel);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element === null) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      // No key is meant for what is behind it, such as the menu it was chosen in.
      event.stopPropagation();
      if (event.repeat && event.key === "Enter") {
        // The key that led here, still held down, is no answer.
        event.preventDefault();
      }
    };
    element.addEventListener("keydown", onKeyDown);
    element.showModal();
    answer.current?.focus();
    return () => {
      element.removeEventListener("keydown", onKeyDown);
      element.close();
    };
  }, []);
  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- Escape does what a press beside it does
    <dialog
      ref={dialog}
      className="confirm"
      aria-labelledby={`${id}question`}
      aria-describedby={effect === null ? undefined : `${id}effect`}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onClick={(event) => {
        event.stopPropagation();
        // What is in it fills it, so only what is around it can be pressed itself.
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <div className="confirm-body">
        <h2 id={`${id}question`}>{question}</h2>
        {effect === null ? null : <p id={`${id}effect`}>{effect}</p>}
        <div className="answers">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="danger"
            ref={answer}
            onClick={({ detail }) => {
              // Nor is the second press of a double click.
              if (detail < 2) {
                onConfirm(detail === 0);
              }
            }}
          >
            {verb}
          </button>
        </div>
      </div>
    </dialog>
  );
}
