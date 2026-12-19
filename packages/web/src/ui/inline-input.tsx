/** @file A button that turns into a one-line input, for naming things without a dialog. */

import { useState, type ReactElement } from "react";

import { useFocusOnMount } from "./focus.js";

/** Inline input settings. */
export interface InlineInputProps {
  readonly label: string;
  /** What the button shows instead of its label, such as a plus sign. */
  readonly face?: string;
  readonly placeholder: string;
  readonly initial?: string;
  readonly className?: string;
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
        title={props.face === undefined ? undefined : props.label}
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
  return (
    <input
      ref={ref}
      className="inline-input"
      aria-label={props.label}
      placeholder={props.placeholder}
      value={value}
      onChange={(event) => {
        props.onChange(event.target.value);
      }}
      onBlur={onDone}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) {
          return;
        }
        if (event.key === "Enter" && value.trim() !== "") {
          props.onSubmit(value.trim());
          onDone();
        } else if (event.key === "Escape") {
          onDone();
        }
      }}
    />
  );
}
