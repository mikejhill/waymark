/** @file Text mode: a list as plain text, one line per task, and under it what saving would do (P8). */

import { useDeferredValue, useMemo, useState, type ReactElement } from "react";

import { ListMarkup, type ListEdit } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { EditedLines, type Review } from "./edited-lines.ts";
import { useFocusOnMount } from "./Focus.tsx";
import { SaveKey } from "./save-key.ts";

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
        {problems.slice(0, EditedLines.listed).map(({ at, message }, index) => (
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
      {edits
        .slice(0, EditedLines.listed)
        .map(({ kind, name, detail }, index) => (
          <li key={index} data-kind={kind}>
            <b>{KINDS[kind]}</b>
            <span>
              {name}
              {detail === "" ? null : <small> {detail}</small>}
            </span>
          </li>
        ))}
      {edits.length > EditedLines.listed ? (
        <li>
          <span>and {String(edits.length - EditedLines.listed)} more</span>
        </li>
      ) : null}
    </ul>
  );
}

/** The text, where the list was. */
export function TextEditor(props: TextEditorProps): ReactElement {
  const area = useFocusOnMount<HTMLTextAreaElement>();
  const [text, write] = useState(props.initial);
  const setText = (next: string): void => {
    write(next);
    props.onKeep?.(next);
  };
  const {
    onClose,
    review = (written: string) => EditedLines.problemsOf(written),
  } = props;
  // A long list is read again once typing pauses for it.
  const settled = useDeferredValue(text);
  // What it changes also depends on what someone else does meanwhile.
  const { state } = useController().context();
  const latest = useDeferredValue(state);
  const [first] = useState(() => review);
  const result = useMemo(
    () => first(settled),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the clock is only for "in 2 hours", so it need not be followed
    [first, settled, latest],
  );
  const tasks = ListMarkup.read(text).lines.filter(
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
          } else if (SaveKey.isPressed(event)) {
            event.preventDefault();
            save();
          } else {
            EditedLines.handle(event, setText);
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
