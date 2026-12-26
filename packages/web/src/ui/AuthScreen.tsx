/** @file First-run setup and sign in. */

import { useState, type ReactElement, type SyntheticEvent } from "react";

import { Palettes } from "../workspace/index.ts";
import { useFocusOnMount } from "./Focus.tsx";
import { Logo } from "./Logo.tsx";
import { PASSWORD_HINT, PasswordField } from "./PasswordField.tsx";
import { DeviceLook } from "./Theme.tsx";

/** Setting up the server, joining by invite, or signing in. */
type AuthMode = "setup" | "join" | "signIn";

/** What the form says in each mode. */
const WORDS: Readonly<
  Record<AuthMode, { title: string; hint: string | null; action: string }>
> = {
  setup: {
    title: "Create Your Account",
    hint: "This server has no account yet. The first account owns this server.",
    action: "Create Account",
  },
  join: {
    title: "Join Waymark",
    hint: "You have an invite to this server. Choose a name and a password.",
    action: "Create Account",
  },
  signIn: { title: "Sign In to Waymark", hint: null, action: "Sign In" },
};

/** Auth screen settings. */
export interface AuthScreenProps {
  readonly mode: AuthMode;
  /** What went wrong before, to say at the start. */
  readonly problem?: string | undefined;
  /** What was done before, to say at the start. */
  readonly notice?: string | undefined;
  /** Called by someone who forgot their password. */
  readonly onForgot?: () => void;
  /** Resolves with an error message, or null on success. */
  readonly onSubmit: (name: string, password: string) => Promise<string | null>;
}

/** The setup or sign-in form. */
export function AuthScreen(props: AuthScreenProps): ReactElement {
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(props.problem ?? null);
  const [busy, setBusy] = useState(false);
  const words = WORDS[props.mode];
  const creating = props.mode !== "signIn";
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
        <Logo palette={Palettes.of(DeviceLook.read().palette)} size={48} />
        <h1>{words.title}</h1>
        {words.hint === null ? null : <p className="hint">{words.hint}</p>}
        {props.notice === undefined ? null : (
          <p role="status">{props.notice}</p>
        )}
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
        <PasswordField
          label="Password"
          value={password}
          onChange={setPassword}
          isNew={creating}
        />
        {creating ? <p className="hint">{PASSWORD_HINT}</p> : null}
        {error === null ? null : (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {words.action}
        </button>
        {props.onForgot === undefined ? null : (
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={props.onForgot}
          >
            Forgot Your Password?
          </button>
        )}
      </form>
    </main>
  );
}
