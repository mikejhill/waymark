/** @file The sub-tasks of a task that is being added: one line each, with an empty one at the end (P1). */

import { TaskLineParser, type LineContext } from "@waymark/core";
import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";
import { flushSync } from "react-dom";

import { Icon } from "./Icons.tsx";
import { LineText } from "./line-text.ts";
import { LineLayer } from "./LineLayer.tsx";
import { SaveKey } from "./save-key.ts";
import { useSuggesting } from "./Suggest.tsx";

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
  /** Move it by so many places. */
  readonly onMove: (by: number) => void;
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
  const { tokens } = useMemo(
    () => TaskLineParser.parse(text, context),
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
  const takesWithCtrl = (
    event: KeyboardEvent<HTMLTextAreaElement>,
  ): boolean => {
    if (SaveKey.isPressed(event)) {
      props.onSubmit();
      return true;
    }
    if (/^Arrow(Up|Down)$/.test(event.key) && !event.shiftKey) {
      props.onMove(event.key === "ArrowUp" ? -1 : 1);
      return true;
    }
    return false;
  };
  // In a line of several rows the arrows go through them first.
  const leaves = (event: KeyboardEvent<HTMLTextAreaElement>): boolean =>
    !LineText.staysIn(event.currentTarget, event.key) && props.onKey(event.key);
  const takes = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return takesWithCtrl(event);
    }
    if (event.shiftKey) {
      return false;
    }
    if (event.key === "Escape" && !suggesting.takesKey(event.key)) {
      props.onCancel?.();
      event.currentTarget.blur();
      return true;
    }
    return (
      event.key === "Escape" || suggesting.takesKey(event.key) || leaves(event)
    );
  };
  return (
    <div className="capture-field sub-line" ref={root}>
      <div className="capture-text">
        <LineLayer text={text} tokens={tokens} />
        <textarea
          className="capture-input"
          aria-label={`Sub-Task ${String(index + 1)}`}
          placeholder={last ? "Add a sub-task" : ""}
          rows={1}
          value={text}
          spellCheck={false}
          autoComplete="off"
          enterKeyHint="next"
          aria-autocomplete="list"
          {...suggesting.aria}
          onChange={(event) => {
            if (LineText.isEnter(event.nativeEvent)) {
              if (!suggesting.takesKey("Enter")) {
                props.onKey("Enter");
              }
              return;
            }
            const { value, caret } = LineText.of(event.target);
            const isAsTyped = value === event.target.value;
            flushSync(() => {
              props.onText(value);
            });
            if (!isAsTyped) {
              event.target.setSelectionRange(caret, caret);
            }
            suggesting.offerAt(caret);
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
              const before = text.slice(0, selectionStart);
              const after = text.slice(selectionEnd);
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
      </div>
      {last ? null : <SubTaskGrip index={index} onMove={props.onMove} />}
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

/** What a sub-task is moved by: dragged with a mouse or a finger. The keys for it work in the line itself. */
function SubTaskGrip(props: {
  readonly index: number;
  readonly onMove: (by: number) => void;
}): ReactElement {
  const { index, onMove } = props;
  const from = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <button
      type="button"
      tabIndex={-1}
      className="icon-button sub-grip"
      aria-label={`Move Sub-Task ${String(index + 1)}`}
      title="Drag to move. Keys: Alt ↑ and Alt ↓"
      onPointerDown={(event) => {
        // The line keeps the caret, and a phone its keyboard.
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        from.current = event.clientY;
        setDragging(true);
      }}
      onPointerMove={(event) => {
        const row = event.currentTarget.closest<HTMLElement>(".sub-line");
        if (from.current === null || row === null) {
          return;
        }
        const offset = event.clientY - from.current;
        row.style.translate = `0 ${String(offset)}px`;
      }}
      onPointerUp={(event) => {
        const row = event.currentTarget.closest<HTMLElement>(".sub-line");
        if (from.current !== null && row !== null) {
          const by = Math.round(
            (event.clientY - from.current) / row.offsetHeight,
          );
          row.style.translate = "";
          if (by !== 0) {
            onMove(by);
          }
        }
        from.current = null;
        setDragging(false);
      }}
      onPointerCancel={(event) => {
        event.currentTarget
          .closest<HTMLElement>(".sub-line")
          ?.style.removeProperty("translate");
        from.current = null;
        setDragging(false);
      }}
      aria-pressed={dragging}
    >
      <Icon name="grip" />
    </button>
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
      list.current?.querySelectorAll("textarea")[goTo.current]?.focus();
      goTo.current = null;
    }
  });
  const change = (next: readonly string[], at: number): void => {
    goTo.current = at;
    onChange(next);
  };
  const goToRow = (index: number): boolean => {
    const input = list.current?.querySelectorAll("textarea")[index];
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
          onMove={(by) => {
            // The empty one stays at the end.
            const most = rows.length - 2;
            const to = Math.max(0, Math.min(most, index + by));
            if (index <= most && to !== index) {
              const rest = rows.toSpliced(index, 1);
              change(rest.toSpliced(to, 0, text), to);
            }
          }}
          onRemove={() => {
            change(rows.toSpliced(index, 1), index);
          }}
        />
      ))}
    </div>
  );
}
