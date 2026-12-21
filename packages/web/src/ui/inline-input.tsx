/** @file A button that turns into a one-line input, for naming things without a dialog. */

import {
  useEffect,
  useId,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";

import type { QueryProblem } from "../workspace/index.js";
import { useFocusOnMount } from "./focus.js";
import { selectProblem } from "./marked-query.js";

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
  /** Called with the trimmed, non-empty value. */
  readonly onSubmit: (value: string) => void;
}

/** Shows `label` as a button until pressed, then an input; Enter submits, Escape cancels. */
export function InlineInput(props: InlineInputProps): ReactElement {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(props.initial ?? "");
  if (!editing) {
    return (
      <button
        type="button"
        className={props.className ?? "quiet"}
        aria-label={props.face === undefined ? undefined : props.label}
        title={
          props.tip ?? (props.face === undefined ? undefined : props.label)
        }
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
      }}
    />
  );
}

/** The input shown while editing. */
function EditingInput(
  props: InlineInputProps & {
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly onDone: () => void;
  },
): ReactElement {
  const ref = useFocusOnMount<HTMLInputElement>();
  const { value, onDone } = props;
  const [problem, setProblem] = useState<string | null>(null);
  const problemId = useId();
  const [opened] = useState(value);
  const [wrongAtFirst] = useState(props.wrong ?? null);
  useEffect(() => {
    if (wrongAtFirst !== null) {
      selectProblem(ref.current, wrongAtFirst);
    }
  }, [ref, wrongAtFirst]);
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
