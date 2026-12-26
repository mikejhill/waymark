/** @file The second step of signing in: a code from an authenticator app, or a recovery code. */

import { useState, type ReactElement, type SyntheticEvent } from "react";

import { Palettes } from "../workspace/index.ts";
import { useFocusOnMount } from "./Focus.tsx";
import { Logo } from "./Logo.tsx";
import { DeviceLook } from "./Theme.tsx";

/** The form. */
export function CodeScreen(props: {
  /** Resolves with an error message, or null on success. */
  readonly onSubmit: (code: string) => Promise<string | null>;
  readonly onBack: () => void;
}): ReactElement {
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useFocusOnMount<HTMLInputElement>();

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    setBusy(true);
    void props.onSubmit(code.trim()).then((message) => {
      setError(message);
      setBusy(false);
      input.current?.select();
    });
  };

  return (
    <main className="auth">
      <form className="auth-card" onSubmit={submit}>
        <Logo palette={Palettes.of(DeviceLook.read().palette)} size={48} />
        <h1>Enter Your Code</h1>
        <p className="hint">
          {recovery
            ? "Use one of the codes you saved when you turned on two-step sign-in. Each works once."
            : "Your authenticator app shows a new code for Waymark every 30 seconds."}
        </p>
        <label className="field code-field">
          <span>{recovery ? "Recovery Code" : "Code"}</span>
          <input
            ref={input}
            // Another kind of keyboard needs another field on some phones.
            key={recovery ? "recovery" : "app"}
            inputMode={recovery ? "text" : "numeric"}
            autoComplete={recovery ? "off" : "one-time-code"}
            autoCapitalize="characters"
            spellCheck={false}
            value={code}
            required
            onChange={(event) => {
              setCode(event.currentTarget.value);
            }}
          />
        </label>
        {error === null ? null : (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy}>
          Sign In
        </button>
        <div className="form-actions">
          <button
            type="button"
            className="quiet"
            onClick={() => {
              setRecovery(!recovery);
              setCode("");
              setError(null);
              setTimeout(() => input.current?.focus(), 0);
            }}
          >
            {recovery ? "Use Your App" : "Use a Recovery Code"}
          </button>
          <button
            type="button"
            className="quiet"
            // A right code that is on its way would still sign in.
            disabled={busy}
            onClick={props.onBack}
          >
            Back
          </button>
        </div>
      </form>
    </main>
  );
}
