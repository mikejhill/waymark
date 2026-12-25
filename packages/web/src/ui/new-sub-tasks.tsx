/** @file The sub-tasks of a task that is being added: one line each, with an empty one at the end (P1). */

import {
  useLayoutEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import { parseTaskLine, type LineContext } from "@waymark/core";

import { Icon } from "./icons.js";
import { LineLayer } from "./line-layer.js";
import { isSave } from "./save-key.js";
import { useSuggesting } from "./suggest.js";

/** Settings of the sub-tasks. */
export interface NewSubTasksProps {
  readonly lines: readonly string[];
  /** What a line can name; a place is only text in it. */
  readonly context: LineContext;
  /** The project the task goes to, whose people can be named. */
  readonly projectId: string;
  readonly onChange: (lines: readonly string[]) => void;
  /** Adds the task with all of them. */
  readonly onSubmit: () => void;
  readonly onCancel: (() => void) | undefined;
}

/** What a row can ask for. */
interface RowActions {
  readonly onText: (text: string) => void;
  /** It became several lines, as when they were pasted into it. */
  readonly onLines: (lines: readonly string[]) => void;
  /** Handle Enter, an arrow, or Backspace in an empty row; true when it did something. */
  readonly onKey: (key: string) => boolean;
  readonly onRemove: () => void;
}

/** One sub-task's line. */
function Row(
  props: Omit<NewSubTasksProps, "lines" | "onChange"> &
    RowActions & {
      readonly index: number;
      readonly text: string;
      /** Whether it is the empty one at the end. */
      readonly last: boolean;
    },
): ReactElement {
  const { index, text, context, last } = props;
  const root = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const { tokens } = useMemo(
    () => parseTaskLine(text, context),
    [text, context],
  );
  const suggesting = useSuggesting({
    text,
    context,
    root,
    fixedPlace: true,
    projectId: props.projectId,
    atHand: undefined,
    onEdit: ({ line }) => {
      props.onText(line);
    },
  });
  const takes = (event: KeyboardEvent<HTMLInputElement>): boolean => {
    if (isSave(event)) {
      props.onSubmit();
      return true;
    }
    if (event.shiftKey || event.ctrlKey || event.altKey) {
      return false;
    }
    if (event.key === "Escape" && !suggesting.takesKey(event.key)) {
      props.onCancel?.();
      event.currentTarget.blur();
      return true;
    }
    return (
      event.key === "Escape" ||
      suggesting.takesKey(event.key) ||
      props.onKey(event.key)
    );
  };
  return (
    <div className="capture-field sub-line" ref={root}>
      <LineLayer text={text} tokens={tokens} layerRef={layer} />
      <input
        className="capture-input"
        aria-label={`Sub-Task ${String(index + 1)}`}
        placeholder={last ? "Add a sub-task" : ""}
        value={text}
        spellCheck={false}
        autoComplete="off"
        enterKeyHint="next"
        aria-autocomplete="list"
        {...suggesting.aria}
        onChange={(event) => {
          props.onText(event.target.value);
          suggesting.offerAt(event.target.selectionStart);
        }}
        onScroll={(event) => {
          if (layer.current !== null) {
            layer.current.scrollLeft = event.currentTarget.scrollLeft;
          }
        }}
        onBlur={() => {
          suggesting.offerAt(null);
        }}
        onKeyDown={(event) => {
          if (!event.nativeEvent.isComposing && takes(event)) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onPaste={(event) => {
          const lines = event.clipboardData
            .getData("text")
            .split(/\r?\n/)
            // The bullets of a list are not part of what is in it.
            .map((line) =>
              line.replace(/^\s*(?:[-*+] (?:\[[ xX]\] )?)?/, "").trim(),
            )
            .filter((line) => line !== "");
          if (lines.length > 1) {
            event.preventDefault();
            const { selectionStart, selectionEnd } = event.currentTarget;
            const before = text.slice(0, selectionStart ?? text.length);
            const after = text.slice(selectionEnd ?? text.length);
            props.onLines(
              [
                `${before}${lines[0] ?? ""}`,
                ...lines.slice(1, -1),
                `${lines.at(-1) ?? ""}${after}`,
              ].map((line) => line.trim()),
            );
          }
        }}
      />
      {last ? null : (
        <button
          type="button"
          // Backspace in an empty line does the same, so Tab goes on to what is next.
          tabIndex={-1}
          className="icon-button"
          aria-label={`Remove Sub-Task ${String(index + 1)}`}
          title="Remove"
          onClick={props.onRemove}
        >
          <Icon name="close" />
        </button>
      )}
      {suggesting.list}
    </div>
  );
}

/** The lines, always with an empty one at the end. Enter goes to the next, and from the empty one it adds the task. */
export function NewSubTasks(props: NewSubTasksProps): ReactElement {
  const { lines, onChange, onSubmit } = props;
  const rows = lines.at(-1) === "" ? lines : [...lines, ""];
  const list = useRef<HTMLDivElement>(null);
  // The row to go to, once it is drawn.
  const goTo = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (goTo.current !== null) {
      list.current?.querySelectorAll("input")[goTo.current]?.focus();
      goTo.current = null;
    }
  });
  const change = (next: readonly string[], at: number): void => {
    goTo.current = at;
    onChange(next);
  };
  const goToRow = (index: number): boolean => {
    const input = list.current?.querySelectorAll("input")[index];
    input?.focus();
    return input !== undefined;
  };
  const onEnter = (index: number): void => {
    if (index === rows.length - 1) {
      onSubmit();
    } else if (rows[index + 1] === "") {
      goToRow(index + 1);
    } else {
      change(rows.toSpliced(index + 1, 0, ""), index + 1);
    }
  };
  const onKey = (key: string, index: number): boolean => {
    switch (key) {
      case "Enter":
        onEnter(index);
        return true;
      case "ArrowDown":
        return goToRow(index + 1);
      case "ArrowUp":
        return goToRow(index - 1);
      case "Backspace":
        if (rows[index] !== "" || index === 0) {
          return false;
        }
        if (index === rows.length - 1) {
          return goToRow(index - 1);
        }
        change(rows.toSpliced(index, 1), index - 1);
        return true;
      default:
        return false;
    }
  };
  return (
    <div className="sub-lines" role="group" aria-label="Sub-Tasks" ref={list}>
      {rows.map((text, index) => (
        <Row
          key={index}
          {...props}
          index={index}
          text={text}
          last={index === rows.length - 1}
          onText={(next) => {
            onChange(rows.with(index, next));
          }}
          onLines={(pasted) => {
            change(
              rows.toSpliced(index, 1, ...pasted),
              index + pasted.length - (index === rows.length - 1 ? 0 : 1),
            );
          }}
          onKey={(key) => onKey(key, index)}
          onRemove={() => {
            change(rows.toSpliced(index, 1), index);
          }}
        />
      ))}
    </div>
  );
}
