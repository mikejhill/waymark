/** @file A button that turns into a one-line input, for naming things without a dialog. */

import {
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type ReactElement,
  type ReactNode,
  type SubmitEvent,
} from "react";

import type { QueryProblem } from "../workspace/index.ts";
import { FocusReturns } from "./focus-returns.ts";
import { useFocusOnMount } from "./Focus.tsx";
import { QueryCursor } from "./MarkedQuery.tsx";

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
          // A new name that was left half typed is still there.
          setValue(props.initial ?? value);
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
        // The focus went with the input, so it goes back to the button.
        FocusReturns.soon(() => {
          button.current?.focus({ preventScroll: true });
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
      QueryCursor.selectProblem(ref.current, wrongAtFirst);
    }
  }, [ref, wrongAtFirst]);
  useEffect(() => {
    if (selects === true) {
      ref.current?.select();
    }
  }, [ref, selects]);
  const isNew = props.initial === undefined && selects !== true;
  const forget = (): void => {
    if (isNew) {
      props.onChange("");
    }
  };
  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    if (value.trim() === "") {
      return;
    }
    if (props.inUse === true && value.trim() === opened.trim()) {
      onDone();
      return;
    }
    const wrong = props.problemOf?.(value) ?? null;
    if (wrong === null) {
      props.onSubmit(value.trim());
      forget();
      onDone();
    } else {
      setProblem(wrong.message);
      QueryCursor.selectProblem(ref.current, wrong);
    }
  };
  const input = (
    <input
      ref={ref}
      // Without it a phone's Enter key goes on to the next field of the page instead.
      enterKeyHint="done"
      className="inline-input"
      aria-label={props.field ?? props.label}
      aria-describedby={problem === null ? undefined : problemId}
      placeholder={props.placeholder}
      value={value}
      onChange={(event) => {
        props.onChange(event.target.value);
        setProblem(null);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          forget();
          onDone();
        }
      }}
    />
  );
  return (
    // A form, as that is what a phone's keyboard is sure to send off.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- it only notices that the focus left
    <form
      className="naming"
      onSubmit={submit}
      onBlur={({ currentTarget, relatedTarget }) => {
        // Not when the keys go on to its button.
        if (!currentTarget.contains(relatedTarget)) {
          onDone();
        }
      }}
    >
      {input}
      {isNew ? (
        <button
          type="submit"
          className="small naming-add"
          // The field keeps the focus, as it goes away without it.
          onPointerDown={(event) => {
            event.preventDefault();
          }}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
        >
          Add
        </button>
      ) : null}
      {problem === null ? null : (
        <p id={problemId} className="query-error" role="alert">
          {problem}
        </p>
      )}
    </form>
  );
}
