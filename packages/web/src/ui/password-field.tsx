/** @file A field for a password, which can show what was typed. */

import { useId, useState, type ReactElement, type Ref } from "react";

/** The shortest password that a new one may be; the server also refuses ones that are easy to guess. */
export const MIN_PASSWORD = 12;

/** What to say under the field for a new password. */
export const PASSWORD_HINT = `Use at least ${String(MIN_PASSWORD)} characters. A few words that do not belong together work well.`;

/** The field. It has no longest length: a browser would cut off what is pasted, without a word. */
export function PasswordField(props: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Whether it is a new password rather than the one in use, which password managers go by. */
  readonly isNew?: boolean;
  /** What Escape does. */
  readonly onCancel?: () => void;
  readonly inputRef?: Ref<HTMLInputElement>;
}): ReactElement {
  const { label, value, onChange, isNew = false, onCancel, inputRef } = props;
  const [shown, setShown] = useState(false);
  const id = useId();
  return (
    <div className="field password-field">
      <label htmlFor={id}>
        <span>{label}</span>
      </label>
      <input
        ref={inputRef}
        id={id}
        type={shown ? "text" : "password"}
        autoComplete={isNew ? "new-password" : "current-password"}
        autoCapitalize="none"
        spellCheck={false}
        required
        minLength={isNew ? MIN_PASSWORD : 1}
        value={value}
        onChange={(event) => {
          onChange(event.currentTarget.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && onCancel !== undefined) {
            event.stopPropagation();
            onCancel();
          }
        }}
      />
      <button
        type="button"
        className="quiet small"
        aria-pressed={shown}
        aria-label="Show What You Typed"
        onClick={() => {
          setShown(!shown);
        }}
      >
        {shown ? "Hide" : "Show"}
      </button>
    </div>
  );
}
