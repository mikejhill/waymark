/** @file The capture line: type a whole task in one line and see what each part sets (P1, P8). */

import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type Ref,
} from "react";

import {
  parseTaskLine,
  type LineContext,
  type LineToken,
  type TaskDraft,
} from "@waymark/core";

import { tokenLabel } from "./token-label.js";

/** Capture line settings. */
export interface CaptureLineProps {
  readonly context: LineContext;
  readonly placeholder: string;
  readonly initial?: string;
  readonly label: string;
  /** Called with the parsed line on Enter; return true to clear the line. */
  readonly onSubmit: (draft: TaskDraft, text: string) => boolean;
  readonly onCancel?: () => void;
  /** Called instead of pasting when the pasted text has several lines. */
  readonly onPasteLines?: (text: string) => void;
  readonly inputRef?: Ref<HTMLInputElement>;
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
  const [text, setText] = useState(props.initial ?? "");
  const [disabled, setDisabled] = useState<readonly number[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const layer = useRef<HTMLDivElement>(null);
  const draft = useMemo(
    () => parseTaskLine(text, { ...props.context, disabled }),
    [text, props.context, disabled],
  );

  const submit = (): void => {
    if (draft.title.trim() === "") {
      setHint("Add a title before the details.");
      return;
    }
    if (onSubmit(draft, text)) {
      setText("");
      setDisabled([]);
    }
    setHint(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onCancel?.();
      event.currentTarget.blur();
    }
  };

  return (
    <div className="capture">
      <div className="capture-field">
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
          onChange={(event) => {
            setText(event.target.value);
            setHint(null);
            if (event.target.value === "") {
              setDisabled([]);
            }
          }}
          onScroll={(event) => {
            if (layer.current !== null) {
              layer.current.scrollLeft = event.currentTarget.scrollLeft;
            }
          }}
          onKeyDown={onKeyDown}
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
      </div>
      <TokenChips
        tokens={draft.tokens}
        onRevert={(token) => {
          setDisabled([...disabled, token.start]);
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
