/** @file A button that turns into a one-line input, for naming things without a dialog. */

import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type ReactElement,
  type ReactNode,
} from "react";

import type { QueryProblem } from "../workspace/index.ts";
import { useFocusOnMount } from "./focus.ts";
import { selectProblem } from "./marked-query.tsx";

/** Inline input settings. */
export interface InlineInputProps {
  readonly label: string;
  /** What the button shows instead of its label, such as a plus sign. */
  readonly face?: ReactNode;
  readonly placeholder: string;
  readonly initial?: string;
  readonly className?: string;
  /** What the button's tooltip says, when its text is not enough. */
  readonly tip?: string;
  /** What the input is called, when the button's text is what it holds. */
  readonly field?: string;
  /** Why a value cannot be used, or null. The input stays open, says so, and selects the part. */
  readonly problemOf?: (value: string) => QueryProblem | null;
  /** What is wrong with the value it opens with, whose part is then selected. */
  readonly wrong?: QueryProblem | null;
  /** Whether the value it opened with is already in use, so entering it again changes nothing. */
  readonly inUse?: boolean;
  /** Told when the button is dragged; without it, it cannot be. */
  readonly onDragStart?: (event: DragEvent) => void;
  /** Whether the text is selected at first, for typing another in its place. */
  readonly selects?: boolean;
  /** Whether the input is open from outside, as by a command. */
  readonly open?: boolean;
  /** Called when the input is gone again. */
  readonly onClosed?: () => void;
  /** Called with the trimmed, non-empty value. */
  readonly onSubmit: (value: string) => void;
}

/** Shows `label` as a button until pressed, then an input; Enter submits, Escape cancels. */
export function InlineInput(props: InlineInputProps): ReactElement {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(props.initial ?? "");
  const button = useRef<HTMLButtonElement>(null);
  if (!editing && props.open !== true) {
    return (
      <button
        ref={button}
        type="button"
        className={props.className ?? "quiet"}
        aria-label={props.face === undefined ? undefined : props.label}
        title={
          props.tip ?? (props.face === undefined ? undefined : props.label)
        }
        draggable={props.onDragStart !== undefined}
        onDragStart={props.onDragStart}
        onClick={() => {
          setValue(props.initial ?? "");
          setEditing(true);
        }}
      >
        {props.face ?? props.label}
      </button>
    );
  }
  return (
    <EditingInput
      {...props}
      value={value}
      onChange={setValue}
      onDone={() => {
        setEditing(false);
        props.onClosed?.();
        // The focus went with the input, so it goes back to the button, once the key that ended
        // the typing is done; a press elsewhere has moved it on already.
        setTimeout(() => {
          if (document.activeElement === document.body) {
            button.current?.focus({ preventScroll: true });
          }
        });
      }}
    />
  );
}

/** The input shown while editing; by itself where something else opens it. */
export function EditingInput(
  props: InlineInputProps & {
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly onDone: () => void;
  },
): ReactElement {
  const ref = useFocusOnMount<HTMLInputElement>();
  const { value, onDone, selects } = props;
  const [problem, setProblem] = useState<string | null>(null);
  const problemId = useId();
  const [opened] = useState(value);
  const [wrongAtFirst] = useState(props.wrong ?? null);
  useEffect(() => {
    if (wrongAtFirst !== null) {
      selectProblem(ref.current, wrongAtFirst);
    }
  }, [ref, wrongAtFirst]);
  useEffect(() => {
    if (selects === true) {
      ref.current?.select();
    }
  }, [ref, selects]);
  const submit = (): void => {
    if (props.inUse === true && value.trim() === opened.trim()) {
      onDone();
      return;
    }
    const wrong = props.problemOf?.(value) ?? null;
    if (wrong === null) {
      props.onSubmit(value.trim());
      onDone();
    } else {
      setProblem(wrong.message);
      selectProblem(ref.current, wrong);
    }
  };
  const input = (
    <input
      ref={ref}
      className="inline-input"
      aria-label={props.field ?? props.label}
      aria-describedby={problem === null ? undefined : problemId}
      placeholder={props.placeholder}
      value={value}
      onChange={(event) => {
        props.onChange(event.target.value);
        setProblem(null);
      }}
      onBlur={onDone}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) {
          return;
        }
        if (event.key === "Enter" && value.trim() !== "") {
          submit();
        } else if (event.key === "Escape") {
          onDone();
        }
      }}
    />
  );
  return problem === null ? (
    input
  ) : (
    <>
      {input}
      <p id={problemId} className="query-error" role="alert">
        {problem}
      </p>
    </>
  );
}
