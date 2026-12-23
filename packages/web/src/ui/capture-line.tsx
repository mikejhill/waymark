/** @file The capture line: type a whole task in one line and see what each part sets (P1, P8). */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";

import {
  offsetsAfterEdit,
  parseTaskLine,
  type LineContext,
  type LineToken,
  type TaskDraft,
} from "@waymark/core";

import type { UnfinishedLine } from "./drafts.js";
import { isSave } from "./save-key.js";
import { useSuggesting } from "./suggest.js";
import { tokenLabel } from "./token-label.js";

/** What is said about a line besides its text. */
export interface LineExtra {
  readonly description: string;
  /** Whether Ctrl asked for more to follow. */
  readonly more: boolean;
}

/** Capture line settings. */
export interface CaptureLineProps {
  readonly context: LineContext;
  /** The project of a task whose line names none; the Inbox when there is none. */
  readonly projectId?: string | null;
  /** The project meant when several have the name in the line. */
  readonly atHand?: string;
  readonly placeholder: string;
  /** What the line starts as; when it changes, a line nobody has touched follows. */
  readonly initial?: string;
  /** A line left unfinished earlier, to go on with. */
  readonly unfinished?: UnfinishedLine;
  readonly label: string;
  /** Called with the parsed line on Enter; return true to clear the line. */
  readonly onSubmit: (draft: TaskDraft, extra: LineExtra) => boolean;
  /** Whether a description can be written with it: once there is a title, or always. */
  readonly describable?: boolean | "always";
  /** What the description starts as, for a task that has one. */
  readonly described?: string;
  readonly onCancel?: () => void;
  /** Called instead of pasting when the pasted text has several lines. */
  readonly onPasteLines?: (text: string) => void;
  readonly inputRef?: Ref<HTMLInputElement>;
  /** Whether the task can only go in one place, as a sub-task does. */
  readonly fixedPlace?: boolean;
  /** Called with the line as it changes, to show it again later. */
  readonly onKeep?: (line: UnfinishedLine) => void;
  /** Buttons under the line; one of type submit saves it, as Enter does. */
  readonly footer?: ReactNode;
}

/** The offsets of the words in a token. */
function wordOffsets({ start, text }: LineToken): number[] {
  return [...text.matchAll(/[^\s,]+/g)].map((word) => start + word.index);
}

/** The line split into plain text and recognized tokens, for the highlight layer. */
function segments(
  text: string,
  tokens: readonly LineToken[],
): { text: string; kind: string | null }[] {
  const sorted = [...tokens].sort((a, b) => a.start - b.start);
  const parts: { text: string; kind: string | null }[] = [];
  let at = 0;
  for (const token of sorted) {
    parts.push(
      { text: text.slice(at, token.start), kind: null },
      { text: text.slice(token.start, token.end), kind: token.kind },
    );
    at = token.end;
  }
  parts.push({ text: text.slice(at), kind: null });
  return parts;
}

/** The text of a line, and the words and description that go with it. */
interface Line {
  readonly text: string;
  readonly setText: (text: string) => void;
  /** The offsets of words kept as text. */
  readonly disabled: readonly number[];
  readonly setDisabled: (offsets: readonly number[]) => void;
  readonly description: string;
  readonly setDescription: (description: string) => void;
  /** Empty all of it, once it is saved. */
  readonly clear: () => void;
  /** Go on from the text as it is now, until someone types in it. */
  readonly touch: () => void;
}

/** What is typed in a line. It follows what it started as until it is touched, and is kept as it changes. */
function useLine({
  initial = "",
  described = "",
  unfinished,
  onKeep,
}: Pick<
  CaptureLineProps,
  "initial" | "described" | "unfinished" | "onKeep"
>): Line {
  const begun = unfinished ?? { text: initial, disabled: [] };
  const [text, setText] = useState(begun.text);
  const [disabled, setDisabled] = useState(begun.disabled);
  const [description, setDescription] = useState(
    unfinished?.description ?? described,
  );
  // The text the line showed before anyone typed in it, or that was saved last.
  const [untouched, setUntouched] = useState(initial);
  const [followed, setFollowed] = useState(initial);
  if (initial !== followed) {
    setFollowed(initial);
    if (text === untouched) {
      setText(initial);
      setDisabled([]);
      setUntouched(initial);
    }
  }
  // At every change, as a line that takes this one's place reads it before this one goes.
  useEffect(() => {
    onKeep?.({ text, disabled, description });
  }, [text, disabled, description, onKeep]);
  return {
    text,
    setText,
    disabled,
    setDisabled,
    description,
    setDescription,
    clear: () => {
      setText("");
      setDescription("");
      setDisabled([]);
    },
    touch: () => {
      setUntouched(text);
    },
  };
}

/** Give up the line, and nothing around it, when Escape is pressed on one of its buttons. */
function useEscapeFromButtons(
  form: RefObject<HTMLFormElement | null>,
  onCancel: (() => void) | undefined,
): void {
  useEffect(() => {
    const element = form.current;
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (
        event.key === "Escape" &&
        event.target instanceof Element &&
        event.target.closest("button") !== null
      ) {
        event.preventDefault();
        event.stopPropagation();
        onCancel?.();
      }
    };
    element?.addEventListener("keydown", onKeyDown);
    return () => {
      element?.removeEventListener("keydown", onKeyDown);
    };
  }, [form, onCancel]);
}

/** A single-line task editor with live token highlights and chips that turn a token back into text. */
export function CaptureLine(props: CaptureLineProps): ReactElement {
  const { inputRef, onSubmit, onCancel, described } = props;
  const line = useLine(props);
  const { text, setText, disabled, setDisabled, description } = line;
  const [hint, setHint] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  useEscapeFromButtons(form, onCancel);
  const root = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const context = useMemo(
    () => ({ ...props.context, disabled }),
    [props.context, disabled],
  );
  const draft = useMemo(() => parseTaskLine(text, context), [text, context]);
  const suggesting = useSuggesting({
    text,
    context,
    root,
    fixedPlace: props.fixedPlace === true,
    projectId: props.projectId,
    atHand: props.atHand,
    onEdit: (edit) => {
      setText(edit.line);
      setDisabled(edit.disabled);
    },
  });
  const submit = (more: boolean): void => {
    if (draft.title.trim() === "") {
      setHint("Add a title before the details.");
      return;
    }
    if (
      onSubmit(draft, {
        description: description.trim() === "" ? "" : description,
        more,
      })
    ) {
      line.clear();
    } else {
      line.touch();
    }
    setHint(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    // A key that ends composing a character is not for the line.
    if (event.nativeEvent.isComposing) {
      return;
    }
    const plain = !event.shiftKey && !event.ctrlKey && !event.altKey;
    if (plain && suggesting.takesKey(event.key)) {
      event.preventDefault();
      event.stopPropagation();
    } else if (event.key === "Enter") {
      event.preventDefault();
      suggesting.offerAt(null);
      submit(event.ctrlKey || event.metaKey);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onCancel?.();
      event.currentTarget.blur();
    }
  };

  return (
    // A form, so that the Enter key of a phone's keyboard, and a submit button, save the line too.
    <form
      className="capture"
      onSubmit={(event) => {
        event.preventDefault();
        suggesting.offerAt(null);
        submit(false);
      }}
      ref={form}
    >
      <div className="capture-field" ref={root}>
        <div className="capture-layer" ref={layer} aria-hidden="true">
          {segments(text, draft.tokens).map((part, index) =>
            part.kind === null ? (
              <span key={index}>{part.text}</span>
            ) : (
              <mark key={index} className={`tok tok-${part.kind}`}>
                {part.text}
              </mark>
            ),
          )}
        </div>
        <input
          ref={inputRef}
          className="capture-input"
          aria-label={props.label}
          placeholder={props.placeholder}
          value={text}
          spellCheck={false}
          autoComplete="off"
          aria-autocomplete="list"
          {...suggesting.aria}
          onChange={(event) => {
            const { value, selectionStart } = event.target;
            setText(value);
            suggesting.offerAt(selectionStart);
            setHint(null);
            setDisabled(
              offsetsAfterEdit(
                text,
                value,
                selectionStart ?? value.length,
                disabled,
              ),
            );
          }}
          onScroll={(event) => {
            if (layer.current !== null) {
              layer.current.scrollLeft = event.currentTarget.scrollLeft;
            }
          }}
          onKeyDown={onKeyDown}
          onKeyUp={(event) => {
            // The list follows the caret in and out of a name.
            if (/^(ArrowLeft|ArrowRight|Home|End)$/.test(event.key)) {
              suggesting.offerAt(event.currentTarget.selectionStart);
            }
          }}
          onBlur={() => {
            suggesting.offerAt(null);
          }}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData("text");
            if (
              props.onPasteLines !== undefined &&
              /\r?\n\s*\S/.test(pasted.trim())
            ) {
              event.preventDefault();
              props.onPasteLines(pasted);
            }
          }}
        />
        {suggesting.list}
      </div>
      {isDescribable(props.describable, `${text}${description}`) ? (
        <NewDescription
          label={described === undefined ? "New Description" : "Description"}
          text={description}
          withButton={props.footer === undefined}
          onChange={line.setDescription}
          onSubmit={() => {
            submit(false);
            // Ready for the next task, where the line is still there.
            root.current?.querySelector("input")?.focus();
          }}
          onCancel={onCancel}
        />
      ) : null}
      <TokenChips
        tokens={draft.tokens}
        onRevert={(token) => {
          // Every word of it, or the rest would be read on its own.
          setDisabled([...disabled, ...wordOffsets(token)]);
        }}
      />
      {hint === null ? null : (
        <p className="capture-hint" role="alert">
          {hint}
        </p>
      )}
      {props.footer}
    </form>
  );
}

/** Whether the description shows, given what is typed so far. */
function isDescribable(
  describable: CaptureLineProps["describable"],
  typed: string,
): boolean {
  return (
    describable === "always" || (describable === true && typed.trim() !== "")
  );
}

/**
 * The description of the task being typed. Tab goes from the line to it, and Ctrl Enter saves the
 * task.
 */
function NewDescription(props: {
  readonly label: string;
  readonly text: string;
  /** Whether to end in a button that adds the task, where nothing else has one. */
  readonly withButton: boolean;
  readonly onChange: (text: string) => void;
  readonly onSubmit: () => void;
  readonly onCancel: (() => void) | undefined;
}): ReactElement {
  return (
    <div className="capture-more">
      <textarea
        aria-label={props.label}
        placeholder="Add a description"
        rows={1}
        value={props.text}
        onChange={(event) => {
          props.onChange(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return;
          }
          if (isSave(event)) {
            event.preventDefault();
            props.onSubmit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            props.onCancel?.();
            event.currentTarget.blur();
          }
        }}
      />
      {props.withButton ? (
        <button type="submit" className="primary small">
          Add
        </button>
      ) : null}
    </div>
  );
}

/** One chip per recognized token; pressing a chip keeps that part as plain text. */
function TokenChips(props: {
  readonly tokens: readonly LineToken[];
  readonly onRevert: (token: LineToken) => void;
}): ReactElement | null {
  if (props.tokens.length === 0) {
    return null;
  }
  return (
    <ul className="chips" aria-label="Recognized Details">
      {props.tokens.map((token) => (
        <li key={`${String(token.start)}-${token.kind}`}>
          <button
            type="button"
            className={`chip tok-${token.kind}`}
            title="Keep as Text"
            onClick={() => {
              props.onRevert(token);
            }}
          >
            {tokenLabel(token)} <span aria-hidden="true">×</span>
            <span className="visually-hidden">Keep as Text</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
