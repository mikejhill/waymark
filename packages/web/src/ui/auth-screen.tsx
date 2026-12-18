/** @file First-run setup and sign in. */

import { useState, type ReactElement, type SyntheticEvent } from "react";

import { useFocusOnMount } from "./focus.js";

/** Auth screen settings. */
export interface AuthScreenProps {
  readonly mode: "setup" | "signIn";
  /** Resolves with an error message, or null on success. */
  readonly onSubmit: (name: string, password: string) => Promise<string | null>;
}

/** The setup or sign-in form. */
export function AuthScreen(props: AuthScreenProps): ReactElement {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setup = props.mode === "setup";
  const nameInput = useFocusOnMount<HTMLInputElement>();

  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    setBusy(true);
    void props.onSubmit(name.trim(), password).then((message) => {
      setError(message);
      setBusy(false);
    });
  };

  return (
    <main className="auth">
      <form className="auth-card" onSubmit={submit}>
        <img src="/icon.svg" alt="" width={48} height={48} />
        <h1>{setup ? "Create Your Account" : "Sign In to Waymark"}</h1>
        {setup ? (
          <p className="hint">
            This server has no account yet. The first account owns this server.
          </p>
        ) : null}
        <label className="field">
          <span>Name</span>
          <input
            ref={nameInput}
            autoComplete="username"
            value={name}
            required
            maxLength={60}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            autoComplete={setup ? "new-password" : "current-password"}
            value={password}
            required
            minLength={setup ? 10 : 1}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
        </label>
        {setup ? <p className="hint">Use at least 10 characters.</p> : null}
        {error === null ? null : (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {setup ? "Create Account" : "Sign In"}
        </button>
      </form>
    </main>
  );
}
