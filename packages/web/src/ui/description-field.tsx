/** @file The description of a task or project: text edited where it stands. */

import { useEffect, useRef, type ReactElement } from "react";

import { useFieldDraft } from "./field-draft.js";
import { isSave } from "./save-key.js";

/** Description settings. */
export interface DescriptionFieldProps {
  /** What it describes, the same each time it is shown. */
  readonly draftKey: string;
  readonly text: string;
  readonly editable: boolean;
  /** What its tooltip says. */
  readonly tip?: string | undefined;
  /** Keep the text; return whether it could be. */
  readonly onSave: (text: string) => boolean;
}

/**
 * A description, saved on leaving the field or the page, or with Ctrl and Enter. Until it is edited it follows
 * other devices.
 */
export function DescriptionField(props: DescriptionFieldProps): ReactElement {
  const { draft, setDraft, settle } = useFieldDraft(props.draftKey);
  const leave = (): void => {
    if (draft !== null) {
      settle(draft === props.text || props.onSave(draft));
    }
  };
  // A field that goes away with the focus in it, as with the Back button, is never blurred.
  const latest = useRef(leave);
  useEffect(() => {
    latest.current = leave;
  });
  useEffect(
    () => () => {
      latest.current();
    },
    [],
  );
  return (
    <textarea
      className="description-field"
      aria-label="Description"
      title={props.tip}
      value={draft ?? props.text}
      rows={1}
      readOnly={!props.editable}
      placeholder="Add a description"
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={leave}
      onKeyDown={(event) => {
        if (isSave(event)) {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}
