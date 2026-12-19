/** @file The capture line: type a whole task in one line and see what each part sets (P1, P8). */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type Ref,
} from "react";

import {
  offsetsAfterEdit,
  parseTaskLine,
  type LineContext,
  type LineToken,
  type TaskDraft,
} from "@waymark/core";

import { useSuggesting } from "./suggest.js";
import { tokenLabel } from "./token-label.js";

/** Capture line settings. */
export interface CaptureLineProps {
  readonly context: LineContext;
  readonly placeholder: string;
  /** What the line starts as; when it changes, a line nobody has touched follows. */
  readonly initial?: string;
  /** A line left unfinished earlier, to go on with. */
  readonly unfinished?: UnfinishedLine;
  readonly label: string;
  /** Called with the parsed line on Enter; return true to clear the line. */
  readonly onSubmit: (draft: TaskDraft, text: string) => boolean;
  readonly onCancel?: () => void;
  /** Called instead of pasting when the pasted text has several lines. */
  readonly onPasteLines?: (text: string) => void;
  readonly inputRef?: Ref<HTMLInputElement>;
  /** Whether the task can only go in one place, as a sub-task does. */
  readonly fixedPlace?: boolean;
  /** Called with what is left in the line when it goes away, to show it again later. */
  readonly onLeave?: (line: UnfinishedLine) => void;
}

/** A line as it was left: its text, and the offsets of words kept as text. */
export interface UnfinishedLine {
  readonly text: string;
  readonly disabled: readonly number[];
}

/** The offsets of the words in a token. */
function wordOffsets({ start, text }: LineToken): number[] {
  return [...text.matchAll(/[^\s,]+/g)].map((word) => start + word.index);
}

/** Hand over the line when it goes away. */
function useLeaving(
  text: string,
  disabled: readonly number[],
  onLeave: CaptureLineProps["onLeave"],
): void {
  const latest = useRef<UnfinishedLine>({ text, disabled });
  useEffect(() => {
    latest.current = { text, disabled };
  }, [text, disabled]);
  useEffect(
    () => () => {
      onLeave?.(latest.current);
    },
    [onLeave],
  );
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

/** A single-line task editor with live token highlights and chips that turn a token back into text. */
export function CaptureLine(props: CaptureLineProps): ReactElement {
  const { inputRef, onSubmit, onCancel } = props;
  const initial = props.initial ?? "";
  const [text, setText] = useState(props.unfinished?.text ?? initial);
  const [disabled, setDisabled] = useState(props.unfinished?.disabled ?? []);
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
  const [hint, setHint] = useState<string | null>(null);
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
    onEdit: (edit) => {
      setText(edit.line);
      setDisabled(edit.disabled);
    },
  });
  useLeaving(text, disabled, props.onLeave);

  const submit = (): void => {
    if (draft.title.trim() === "") {
      setHint("Add a title before the details.");
      return;
    }
    if (onSubmit(draft, text)) {
      setText("");
      setDisabled([]);
    } else {
      setUntouched(text);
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
      submit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onCancel?.();
      event.currentTarget.blur();
    }
  };

  return (
    <div className="capture">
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
