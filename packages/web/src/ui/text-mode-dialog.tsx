/** @file The text mode dialog: a list as plain text, one task line per row (P8). */

import { useEffect, useState, type ReactElement } from "react";

import { parseListText } from "../workspace/index.js";
import { useFocusOnMount } from "./focus.js";
import { Backdrop } from "./overlays.js";

/** Text mode dialog settings. */
export interface TextModeDialogProps {
  readonly title: string;
  readonly initial: string;
  /** More to know about writing this text. */
  readonly hint?: string;
  /** Label for the save button, given how many task rows the text holds. */
  readonly saveLabel: (rows: number) => string;
  /** Apply the text; return true to close the dialog. */
  readonly onSave: (text: string) => boolean;
  readonly onClose: () => void;
}

/** The dialog. */
export function TextModeDialog(props: TextModeDialogProps): ReactElement {
  const area = useFocusOnMount<HTMLTextAreaElement>();
  const [text, setText] = useState(props.initial);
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
  const rows = parseListText(text).filter(
    (line) => line.kind === "task",
  ).length;
  const save = (): void => {
    if (props.onSave(text)) {
      onClose();
    }
  };
  return (
    <Backdrop onClose={onClose}>
      <div
        className="dialog text-mode"
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
      >
        <h2>{props.title}</h2>
        <p className="hint">
          One task per line, written as in the capture line. Indent with two
          spaces for a sub-task. A line ending in a colon is a section.{" "}
          {props.hint}
        </p>
        <textarea
          ref={area}
          aria-label="List as Text"
          value={text}
          spellCheck={false}
          rows={14}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              save();
            } else if (event.key === "Tab") {
              event.preventDefault();
              indent(event.currentTarget, event.shiftKey, setText);
            }
          }}
        />
        <div className="dialog-actions">
          <span className="hint">Ctrl Enter to save</span>
          <button type="button" className="quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={save}>
            {props.saveLabel(rows)}
          </button>
        </div>
      </div>
    </Backdrop>
  );
}

/** Indent the lines under the selection by one level, or outdent them with Shift. */
function indent(
  area: HTMLTextAreaElement,
  outdent: boolean,
  setText: (text: string) => void,
): void {
  const { value, selectionStart, selectionEnd } = area;
  const start = value.lastIndexOf("\n", selectionStart - 1) + 1;
  const lines = value.slice(start, selectionEnd).split("\n");
  const changed = lines
    .map((line) => (outdent ? line.replace(/^ {1,2}|^\t/, "") : `  ${line}`))
    .join("\n");
  const next = value.slice(0, start) + changed + value.slice(selectionEnd);
  setText(next);
  const shift = changed.length - (selectionEnd - start);
  requestAnimationFrame(() => {
    area.selectionStart = Math.max(start, selectionStart + (outdent ? -2 : 2));
    area.selectionEnd = selectionEnd + shift;
  });
}
