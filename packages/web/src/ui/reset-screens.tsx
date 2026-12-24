/** @file Getting back in without the password: asking for a link, and setting a new password with one. */

import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type SyntheticEvent,
} from "react";

import type { Transport } from "../sync/index.js";
import { paletteOf } from "../workspace/index.js";
import { problemText } from "./confirm-password.js";
import { useFocusOnMount } from "./focus.js";
import { Logo } from "./logo.js";
import { PASSWORD_HINT, PasswordField } from "./password-field.js";
import { readLook } from "./theme.js";

/** The card that both screens show. */
function Card(props: {
  readonly title: string;
  readonly error?: string | null;
  readonly onSubmit: () => void;
  readonly children: ReactNode;
  /** What to press, below the error. */
  readonly actions: ReactNode;
}): ReactElement {
  const { error = null } = props;
  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    props.onSubmit();
  };
  return (
    <main className="auth">
      <form className="auth-card" onSubmit={submit}>
        <Logo palette={paletteOf(readLook().palette)} size={48} />
        <h1>{props.title}</h1>
        {props.children}
        {error === null ? null : (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {props.actions}
      </form>
    </main>
  );
}

/** Asks for a link by email, or says who can make one. */
export function ForgotScreen(props: {
  readonly byEmail: boolean;
  readonly ask: (name: string) => Promise<void>;
  readonly onBack: () => void;
}): ReactElement {
  const { byEmail } = props;
  const [name, setName] = useState("");
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useFocusOnMount<HTMLInputElement>();
  const back = useFocusOnMount<HTMLButtonElement>();
  const canAsk = byEmail && !asked;
  const submit = (): void => {
    if (!canAsk) {
      props.onBack();
      return;
    }
    setBusy(true);
    setError(null);
    props
      .ask(name.trim())
      .then(
        () => {
          setAsked(true);
          setTimeout(() => back.current?.focus(), 0);
        },
        (problem: unknown) => {
          setError(problemText(problem));
        },
      )
      .finally(() => {
        setBusy(false);
      });
  };
  return (
    <Card
      title="Get Back In"
      error={error}
      onSubmit={submit}
      actions={
        <>
          {canAsk ? (
            <button type="submit" className="primary" disabled={busy}>
              Send Link
            </button>
          ) : null}
          <button
            ref={canAsk ? null : back}
            type="button"
            className="quiet"
            onClick={props.onBack}
          >
            Back to Sign In
          </button>
        </>
      }
    >
      {asked ? (
        <p role="status">
          If that account has a recovery email, a link that sets a new password
          is on its way. It works for 1 hour.
        </p>
      ) : null}
      {canAsk ? (
        <>
          <p className="hint">
            A link that sets a new password goes to your recovery email, if you
            have set one.
          </p>
          <label className="field">
            <span>Name</span>
            <input
              ref={input}
              autoComplete="username"
              value={name}
              required
              maxLength={60}
              onChange={(event) => {
                setName(event.currentTarget.value);
              }}
            />
          </label>
        </>
      ) : null}
      <p className="hint">
        {byEmail ? "Without one, the" : "The"} owner of this server can make a
        link for you, in Settings under People. If you are the owner, see{" "}
        <a
          href="https://github.com/mikejhill/waymark/blob/main/docs/security.md#if-you-forget-your-password"
          target="_blank"
          rel="noreferrer"
        >
          how to make one on the server itself
        </a>
        .
      </p>
    </Card>
  );
}

/** Sets a new password with a link. */
export function ResetScreen(props: {
  readonly token: string;
  readonly transport: Pick<Transport, "resetName" | "resetPassword">;
  /** Called with what to say once it is done, or null when the person leaves. */
  readonly onLeave: (notice: string | null) => void;
}): ReactElement {
  const { token, transport, onLeave } = props;
  /** Undefined until it is known; null when the link is no good. */
  const [name, setName] = useState<string | null>();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useFocusOnMount<HTMLInputElement>();
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  useEffect(() => {
    transport.resetName(token).then(setName, (problem: unknown) => {
      setError(problemText(problem));
      setName(null);
    });
  }, [transport, token]);
  const submit = (): void => {
    setBusy(true);
    transport.resetPassword(token, password).then(
      () => {
        // Whoever went back meanwhile is somewhere else by now.
        if (!left.current) {
          onLeave("Your new password is set. Sign in with it.");
        }
      },
      (problem: unknown) => {
        setError(problemText(problem));
        setBusy(false);
      },
    );
  };
  const works = name !== null;
  return (
    <Card
      title="Set a New Password"
      error={error}
      onSubmit={submit}
      actions={
        <>
          {works ? (
            <button type="submit" className="primary" disabled={busy}>
              Set Password
            </button>
          ) : null}
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() => {
              onLeave(null);
            }}
          >
            {works ? "Cancel" : "Go to Waymark"}
          </button>
        </>
      }
    >
      {works ? (
        <>
          <p className="hint">
            {name === undefined ? "" : `For the account ${name}. `}This signs
            out every device.
          </p>
          <input hidden readOnly autoComplete="username" value={name ?? ""} />
          <PasswordField
            label="New Password"
            value={password}
            onChange={setPassword}
            inputRef={input}
            isNew
          />
          <p className="hint">{PASSWORD_HINT}</p>
        </>
      ) : null}
    </Card>
  );
}
