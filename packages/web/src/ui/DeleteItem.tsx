/** @file Deleting a place, which asks first, right where it was chosen. */

import type { Command } from "@waymark/sync";
import { useId, useRef, useState, type ReactElement } from "react";
import { flushSync } from "react-dom";

import { Deletions } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { useFocusOnMount } from "./Focus.tsx";

/** What is asked before something is deleted, with the two answers. */
export function DeleteQuestion(props: {
  /** What would be deleted, as "Garden" or "3 labels". */
  readonly name: string;
  readonly effect: string | null;
  /** Set outside a menu, where nothing else takes Escape. */
  readonly isAlone?: boolean;
  readonly onCancel: () => void;
  /** @param byKeys - Whether the answer came from the keyboard. */
  readonly onDelete: (byKeys: boolean) => void;
}): ReactElement {
  const answer = useFocusOnMount<HTMLButtonElement>();
  const effect = useId();
  const question = `Delete ${props.name}?`;
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape is an answer wherever the focus is in it
    <div
      className="delete-question"
      role="group"
      aria-label={question}
      onKeyDown={(event) => {
        if (event.key === "Escape" && props.isAlone === true) {
          event.preventDefault();
          event.stopPropagation();
          props.onCancel();
        } else if (event.repeat && event.key === "Enter") {
          // The key that chose Delete, still held down, is no answer.
          event.preventDefault();
        }
      }}
    >
      <p>
        <strong>{question}</strong>
        {props.effect === null ? null : (
          <span id={effect}> {props.effect}</span>
        )}
      </p>
      <div className="answers">
        <button type="button" className="small" onClick={props.onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="small danger"
          ref={answer}
          aria-describedby={props.effect === null ? undefined : effect}
          onClick={({ detail }) => {
            // Nor is the second press of a double click.
            if (detail < 2) {
              props.onDelete(detail === 0);
            }
          }}
        >
          Delete
        </button>
      </div>
    </div>
  );
}

/** A button that deletes something once it has asked. */
export function DeleteItem(props: {
  /** What the button says. */
  readonly label: string;
  readonly name: string;
  readonly id: string;
  readonly commands: () => readonly Command[];
  /** What to say about it, when the commands do not show it. */
  readonly effect?: string;
  /** Set outside a menu: how the button looks there. */
  readonly className?: string;
  readonly onDelete: (byKeys: boolean) => void;
}): ReactElement {
  const controller = useController();
  const [asking, setAsking] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const { className } = props;
  if (asking) {
    return (
      <DeleteQuestion
        name={props.name}
        effect={
          props.effect ??
          new Deletions(controller.context().state).effectOf(props.commands(), [
            props.id,
          ])
        }
        isAlone={className !== undefined}
        onCancel={() => {
          flushSync(() => {
            setAsking(false);
          });
          button.current?.focus();
        }}
        onDelete={props.onDelete}
      />
    );
  }
  return (
    <button
      type="button"
      className={className ?? "menu-item danger"}
      data-item="delete"
      ref={button}
      onClick={() => {
        setAsking(true);
      }}
    >
      {props.label}
    </button>
  );
}
