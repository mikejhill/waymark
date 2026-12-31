/** @file First-run setup and sign in. */

import {
  useCallback,
  useEffect,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from "react";

import type { SignInApi } from "../sync/index.ts";
import { Palettes } from "../workspace/index.ts";
import { CanceledError } from "./ConfirmPassword.tsx";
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

/** What to say above the fields. */
function hintFor(mode: AuthMode, knownName: string | undefined): string | null {
  return knownName === undefined
    ? WORDS[mode].hint
    : `Hello ${knownName}. Your account is ready: choose a password for it. You sign in with this name.`;
}

/** Auth screen settings. */
interface AuthScreenProps {
  readonly mode: AuthMode;
  /** The name of the account an invite opens, which stays as it is. */
  readonly knownName?: string | undefined;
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
  const [name, setName] = useState(props.knownName ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(props.problem ?? null);
  const [busy, setBusy] = useState(false);
  const words = WORDS[props.mode];
  const creating = props.mode !== "signIn";
  const { knownName } = props;
  const firstInput = useFocusOnMount<HTMLInputElement>();
  const hint = hintFor(props.mode, knownName);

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
        {hint === null ? null : <p className="hint">{hint}</p>}
        {props.notice === undefined ? null : (
          <p role="status">{props.notice}</p>
        )}
        <label className="field">
          <span>Name</span>
          <input
            ref={knownName === undefined ? firstInput : null}
            readOnly={knownName !== undefined}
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
          {...(knownName === undefined ? {} : { inputRef: firstInput })}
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

/** What is known about an invite. */
type Invite =
  | { readonly kind: "asking" }
  | { readonly kind: "failed"; readonly problem: string }
  /** The name of the account that waits behind it, if one does. */
  | { readonly kind: "works"; readonly name: string | null };

/** Joins with an invite, once it is known whether an account waits behind it. */
export function JoinScreen(props: {
  readonly token: string;
  readonly server: Pick<SignInApi, "inviteName">;
  readonly onSubmit: AuthScreenProps["onSubmit"];
  /** Called by someone who goes on without the invite. */
  readonly onLeave: () => void;
}): ReactElement {
  const { token, server, onSubmit, onLeave } = props;
  const [invite, setInvite] = useState<Invite>({ kind: "asking" });
  const ask = useCallback(() => {
    server.inviteName(token).then(
      (name) => {
        setInvite({ kind: "works", name });
      },
      (error: unknown) => {
        setInvite({
          kind: "failed",
          problem: CanceledError.textOf(error) ?? "Try again.",
        });
      },
    );
  }, [server, token]);
  useEffect(ask, [ask]);
  switch (invite.kind) {
    case "asking":
      return <p className="splash">Loading…</p>;
    case "failed":
      // Not the form: it could ask for a name where the account has one.
      return (
        <main className="auth">
          <div className="auth-card">
            <h1>{WORDS.join.title}</h1>
            <p className="error" role="alert">
              {invite.problem}
            </p>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setInvite({ kind: "asking" });
                ask();
              }}
            >
              Try Again
            </button>
            <button type="button" className="quiet" onClick={onLeave}>
              Go to Sign In
            </button>
          </div>
        </main>
      );
    case "works":
      return (
        <AuthScreen
          mode="join"
          knownName={invite.name ?? undefined}
          onSubmit={onSubmit}
        />
      );
  }
}
