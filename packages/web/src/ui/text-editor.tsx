/** @file Text mode: a list as plain text, one line per task, and under it what saving would do (P8). */

import {
  useDeferredValue,
  useMemo,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import {
  readList,
  type LineProblem,
  type ListEdit,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { useFocusOnMount } from "./focus.js";
import { isSave } from "./save-key.js";

/** What saving a text would do, and what keeps it from being saved. */
interface Review {
  readonly edits: readonly ListEdit[];
  readonly problems: readonly LineProblem[];
}

/** Text mode settings. */
export interface TextEditorProps {
  readonly title: string;
  readonly initial: string;
  /** Whether what is already in the list has a number in front of it. */
  readonly isNumbered?: boolean;
  /** More to know about writing this text. */
  readonly hint?: string;
  /** What saving would do. */
  readonly review?: (text: string) => Review;
  /** Label for the save button, given how many tasks the text holds. */
  readonly saveLabel: (tasks: number) => string;
  /** Apply the text; return true to close it. */
  readonly onSave: (text: string) => boolean;
  /** Called with the text as it changes. */
  readonly onKeep?: (text: string) => void;
  readonly onClose: () => void;
}

/** How many changes are listed before the rest is only counted. */
const LISTED = 12;

/** What each kind of change is called. */
const KINDS: Readonly<Record<ListEdit["kind"], string>> = {
  added: "Add",
  changed: "Change",
  moved: "Move",
  deleted: "Delete",
};

/** What each line means, by how it begins. */
function Legend(props: {
  readonly isNumbered: boolean;
  readonly hint: string | undefined;
}): ReactElement {
  return (
    <>
      <dl className="text-legend">
        {props.isNumbered ? (
          <div>
            <dt>
              <code>[3]</code>
            </dt>
            <dd>
              Already in the list. Keep the number and edit or move the line as
              you like. Its comments, files, and history stay with it. Without
              the line, it goes to the Trash.
            </dd>
          </div>
        ) : null}
        <div>
          <dt>
            <code>Buy milk</code>
          </dt>
          <dd>
            A {props.isNumbered ? "new " : ""}task, written as when you add one.
            Indent it with Tab for a sub-task.
          </dd>
        </div>
        <div>
          <dt>
            <code>## Garden</code>
          </dt>
          <dd>A section, with the tasks under it</dd>
        </div>
        <div>
          <dt>
            <code>&gt; Notes</code>
          </dt>
          <dd>The description of the task above it</dd>
        </div>
      </dl>
      {props.hint === undefined ? null : <p className="hint">{props.hint}</p>}
    </>
  );
}

/** What saving would do, line by line, or what is wrong. */
function Changes({ edits, problems }: Review): ReactElement {
  if (problems.length > 0) {
    return (
      <ul className="text-review" aria-label="Problems">
        {problems.slice(0, LISTED).map(({ at, message }, index) => (
          <li key={index} className="error">
            Line {at}: {message}
          </li>
        ))}
      </ul>
    );
  }
  return edits.length === 0 ? (
    <p className="hint">Nothing is changed yet.</p>
  ) : (
    <ul className="text-review" aria-label="Changes">
      {edits.slice(0, LISTED).map(({ kind, name, detail }, index) => (
        <li key={index} data-kind={kind}>
          <b>{KINDS[kind]}</b>
          <span>
            {name}
            {detail === "" ? null : <small> {detail}</small>}
          </span>
        </li>
      ))}
      {edits.length > LISTED ? (
        <li>
          <span>and {String(edits.length - LISTED)} more</span>
        </li>
      ) : null}
    </ul>
  );
}

/** Nothing to say about a text whose changes are not listed. */
function problemsOf(text: string): Review {
  return { edits: [], problems: readList(text).problems };
}

/** The text, where the list was. */
export function TextEditor(props: TextEditorProps): ReactElement {
  const area = useFocusOnMount<HTMLTextAreaElement>();
  const [text, write] = useState(props.initial);
  const setText = (next: string): void => {
    write(next);
    props.onKeep?.(next);
  };
  const { onClose, review = problemsOf } = props;
  // A long list is read again once typing pauses for it.
  const settled = useDeferredValue(text);
  // What it changes also depends on what someone else does meanwhile.
  const { state } = useController().context();
  const latest = useDeferredValue(state);
  const [first] = useState(() => review);
  const result = useMemo(
    () => first(settled),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [first, settled, latest],
  );
  const tasks = readList(text).lines.filter(
    ({ kind }) => kind === "task",
  ).length;
  const save = (): void => {
    if (review(text).problems.length === 0 && props.onSave(text)) {
      onClose();
    }
  };
  return (
    <section className="inline-form text-mode" aria-label={props.title}>
      <h2>{props.title}</h2>
      <Legend isNumbered={props.isNumbered === true} hint={props.hint} />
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
          if (event.key === "Escape") {
            onClose();
          } else if (isSave(event)) {
            event.preventDefault();
            save();
          } else {
            arrange(event, setText);
          }
        }}
      />
      {props.review === undefined && result.problems.length === 0 ? null : (
        <Changes {...result} />
      )}
      <div className="dialog-actions">
        <span className="hint">
          <kbd>Ctrl Enter</kbd> to save, <kbd>Alt ↑</kbd> <kbd>Alt ↓</kbd> to
          move a line
        </span>
        <button type="button" className="quiet" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={result.problems.length > 0}
          onClick={save}
        >
          {props.saveLabel(tasks)}
        </button>
      </div>
    </section>
  );
}

/** Text and what is selected in it. */
interface Selected {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/** Tab moves the lines in or out, and Alt with an arrow moves them up or down. */
function arrange(
  event: KeyboardEvent<HTMLTextAreaElement>,
  setText: (text: string) => void,
): void {
  const { key, altKey, shiftKey, currentTarget: area } = event;
  const isMove = altKey && (key === "ArrowUp" || key === "ArrowDown");
  if (key !== "Tab" && !isMove) {
    return;
  }
  event.preventDefault();
  const from = {
    text: area.value,
    start: area.selectionStart,
    end: area.selectionEnd,
  };
  const next = isMove
    ? moveLines(from, key === "ArrowUp")
    : indent(from, shiftKey);
  setText(next.text);
  requestAnimationFrame(() => {
    area.setSelectionRange(next.start, next.end);
  });
}

/** Where the lines under a selection begin and end. */
function linesAt({ text, start, end }: Selected): readonly [number, number] {
  const stop = text.indexOf("\n", end);
  return [
    text.lastIndexOf("\n", start - 1) + 1,
    stop === -1 ? text.length : stop,
  ];
}

/** Indent the lines under the selection by one level, or outdent them. */
function indent(from: Selected, outdent: boolean): Selected {
  const { text, start, end } = from;
  const [top] = linesAt(from);
  const changed = text
    .slice(top, end)
    .split("\n")
    .map((line) => (outdent ? line.replace(/^ {1,2}|^\t/, "") : `  ${line}`))
    .join("\n");
  return {
    text: text.slice(0, top) + changed + text.slice(end),
    start: Math.max(top, start + (outdent ? -2 : 2)),
    end: Math.max(top, top + changed.length),
  };
}

/** Swap the lines under the selection with the one above or below. */
function moveLines(from: Selected, up: boolean): Selected {
  const { text, start, end } = from;
  const [top, bottom] = linesAt(from);
  if (up ? top === 0 : bottom === text.length) {
    return from;
  }
  const block = text.slice(top, bottom);
  if (up) {
    const above = text.lastIndexOf("\n", top - 2) + 1;
    const shift = top - above;
    return {
      text: `${text.slice(0, above)}${block}\n${text.slice(above, top - 1)}${text.slice(bottom)}`,
      start: start - shift,
      end: end - shift,
    };
  }
  const next = text.indexOf("\n", bottom + 1);
  const below = next === -1 ? text.length : next;
  const shift = below - bottom;
  return {
    text: `${text.slice(0, top)}${text.slice(bottom + 1, below)}\n${block}${text.slice(below)}`,
    start: start + shift,
    end: end + shift,
  };
}
