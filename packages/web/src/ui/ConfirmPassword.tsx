/** @file Asking for the password again, in place, before a step that gives lasting access. */

import { AppError } from "@waymark/core";
import {
  useCallback,
  useRef,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from "react";

import { ServerError } from "../sync/index.ts";
import { useController } from "./Controller.tsx";
import { FocusReturns } from "./focus-returns.ts";
import { useFocusOnMount } from "./Focus.tsx";
import { PasswordField } from "./PasswordField.tsx";

/** The person chose not to go on, which is nothing to tell them about. */
export class CanceledError extends AppError {
  /** What went wrong in words, or null when the person stopped it. */
  static textOf(problem: unknown): string | null {
    if (problem instanceof CanceledError) {
      return null;
    }
    return problem instanceof Error ? problem.message : "Try again.";
  }
}

/** A step that waits for the password. */
interface Waiting {
  readonly goOn: () => void;
  readonly cancel: () => void;
}

/** The form that asks. */
function ConfirmPassword(props: Waiting): ReactElement {
  const { security, user } = useController();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useFocusOnMount<HTMLInputElement>();
  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    setBusy(true);
    security.confirm(password).then(props.goOn, (error_: unknown) => {
      setError(CanceledError.textOf(error_));
      setBusy(false);
      input.current?.focus();
    });
  };
  return (
    <form
      className="confirm-password"
      aria-label="Confirm Password"
      onSubmit={submit}
    >
      <p>
        Enter your password to continue. You will not be asked again for 15
        minutes.
      </p>
      <input hidden readOnly autoComplete="username" value={user.name} />
      <PasswordField
        label="Password"
        value={password}
        onChange={setPassword}
        onCancel={props.cancel}
        inputRef={input}
      />
      {error === null ? null : (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={busy}>
          Continue
        </button>
        <button type="button" className="quiet" onClick={props.cancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Runs steps that may need the password. */
export interface Confirmation {
  /**
   * Do something, and do it again once the password was given if the server asks for that.
   * @throws CanceledError when the person does not give it.
   */
  readonly confirmed: <T>(work: () => Promise<T>) => Promise<T>;
  /** The form while it asks, or null; show it where the step was started. */
  readonly form: ReactElement | null;
}

/** Ask for the password when a step needs it. */
export function useConfirmation(): Confirmation {
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const last = useRef<Waiting | null>(null);
  const confirmed = useCallback(
    async <T,>(work: () => Promise<T>): Promise<T> => {
      try {
        return await work();
      } catch (error: unknown) {
        if (!(
          error instanceof ServerError && error.code === "confirmPassword"
        )) {
          throw error;
        }
      }
      const before = document.activeElement;
      let mine: Waiting | null = null;
      try {
        await new Promise<void>((resolve, reject) => {
          // One password is for one step: the one that was started last.
          last.current?.cancel();
          mine = {
            goOn: resolve,
            cancel: () => {
              reject(new CanceledError());
            },
          };
          last.current = mine;
          setWaiting(mine);
        });
      } finally {
        setWaiting((shown) => (shown === mine ? null : shown));
        // Where the person was, once the form is gone and what it held back can be used again.
        FocusReturns.soon(() => {
          if (before instanceof HTMLElement) {
            before.focus();
          }
        }, 100);
      }
      return work();
    },
    [],
  );
  return {
    confirmed,
    form: waiting === null ? null : <ConfirmPassword {...waiting} />,
  };
}
