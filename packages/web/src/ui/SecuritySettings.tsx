/** @file The Security screen: the password, the devices that are signed in, and what happened lately. */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type SyntheticEvent,
} from "react";

import { AppAddress } from "../shared/app-address.ts";
import type {
  SecurityEvent,
  SecurityReport,
  SignOutFrom,
} from "../sync/index.ts";
import { CanceledError } from "./ConfirmPassword.tsx";
import { useController } from "./Controller.tsx";
import { useDates } from "./Dates.tsx";
import { useFocusOnMount } from "./Focus.tsx";
import { IntegrationSection } from "./IntegrationParts.tsx";
import { PASSWORD_HINT, PasswordField } from "./PasswordField.tsx";
import { RecoveryEmail } from "./RecoveryEmail.tsx";
import { DeviceText, Sessions } from "./Sessions.tsx";
import { TwoStepSettings } from "./TwoStepSettings.tsx";

/** What each event is called. */
const EVENTS: ReadonlyMap<string, string> = new Map([
  ["accountMade", "Account created"],
  ["signedIn", "Signed in"],
  ["guessed", "Wrong passwords tried"],
  ["passwordChanged", "Password changed"],
  ["resetSent", "Password link sent by email"],
  ["resetMade", "Password link made by the owner"],
  ["passwordReset", "Password set with a link"],
  ["recoveryEmailSet", "Recovery email changed"],
  ["recoveryEmailRemoved", "Recovery email removed"],
  ["codeWrong", "Correct password, wrong code"],
  ["recoveryUsed", "Signed in with a recovery code"],
  ["twoStepOn", "Two-step sign-in turned on"],
  ["twoStepOff", "Two-step sign-in turned off"],
  ["codesMade", "New recovery codes made"],
  ["deviceEnded", "Device signed out"],
  ["othersEnded", "Signed out everywhere else"],
  ["tokenMade", "API token made"],
  ["feedMade", "Calendar link made"],
  ["webhookMade", "Webhook made"],
]);

/** How many events are listed before the rest are asked for. */
const SHOWN = 5;

/** The form that changes the password. */
function ChangePassword(props: {
  readonly onDone: (ended: number) => void;
  readonly onCancel: () => void;
}): ReactElement {
  const { security, user } = useController();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useFocusOnMount<HTMLInputElement>();
  const submit = (event: SyntheticEvent): void => {
    event.preventDefault();
    setBusy(true);
    security
      .changePassword(current, next)
      .then(props.onDone, (error_: unknown) => {
        setError(CanceledError.textOf(error_));
        setBusy(false);
      });
  };
  return (
    <form aria-label="Change Password" onSubmit={submit}>
      <input hidden readOnly autoComplete="username" value={user.name} />
      <PasswordField
        label="Current Password"
        value={current}
        onChange={setCurrent}
        onCancel={props.onCancel}
        inputRef={input}
      />
      <PasswordField
        label="New Password"
        value={next}
        onChange={setNext}
        onCancel={props.onCancel}
        isNew
      />
      <p className="hint">
        {PASSWORD_HINT} Every other device is signed out. API tokens, webhooks,
        and your calendar link go on working.
      </p>
      {error === null ? null : (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={busy}>
          Save Password
        </button>
        <button type="button" className="quiet" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** What happened, newest first. */
function Activity(props: {
  readonly events: readonly SecurityEvent[];
}): ReactElement {
  const { events } = props;
  const dates = useDates();
  const [all, setAll] = useState(false);
  const shown = all ? events : events.slice(0, SHOWN);
  return (
    <IntegrationSection title="Recent Activity" error={null} list={null}>
      <p className="hint">
        If something here was not you, change your password.
      </p>
      <ul className="templates" aria-label="Recent Activity">
        {shown.map(({ at, event, device, address }, index) => (
          <li key={events.length - index} className="template">
            <div className="integration">
              <span className="template-name">
                {EVENTS.get(event) ?? "Something else"}
              </span>
              <p className="hint">
                {dates.moment(new Date(at))} · {DeviceText.nameOf(device)}
                {address === "" ? "" : ` · ${address}`}
              </p>
            </div>
          </li>
        ))}
      </ul>
      {shown.length === events.length ? null : (
        <button
          type="button"
          className="quiet"
          onClick={() => {
            setAll(true);
          }}
        >
          Show All
        </button>
      )}
    </IntegrationSection>
  );
}

/** What there is to say where Home Assistant signs people in: how, where, and what happened. */
function HomeAssistantSecurity(): ReactElement {
  const { report, error, load, fail } = useSecurityReport();
  return (
    <>
      <p className="hint">
        You sign in through Home Assistant. Change your password, turn on
        multi-factor authentication, and sign devices out for good in your Home
        Assistant profile, under Security.
      </p>
      <Sessions
        devices={report?.devices ?? null}
        error={error}
        onChange={load}
        onError={fail}
      />
      {report === null ? null : <Activity events={report.events} />}
    </>
  );
}

/** How the account is protected, read from the server. */
function useSecurityReport(): {
  readonly report: SecurityReport | null;
  readonly setReport: (report: SecurityReport) => void;
  readonly error: string | null;
  /** Read it again. */
  readonly load: () => void;
  /** Say what went wrong. */
  readonly fail: (problem: unknown) => void;
} {
  const { security } = useController();
  const [report, setReport] = useState<SecurityReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fail = useCallback((problem: unknown) => {
    setError(CanceledError.textOf(problem));
  }, []);
  // An answer that was overtaken by a later one is out of date.
  const asked = useRef(0);
  const load = useCallback(() => {
    const turn = ++asked.current;
    security.report().then(
      (next) => {
        if (turn === asked.current) {
          setReport(next);
          setError(null);
        }
      },
      (error_: unknown) => {
        if (turn === asked.current) {
          fail(error_);
        }
      },
    );
  }, [security, fail]);
  useEffect(load, [load]);
  return { report, setReport, error, load, fail };
}

/** What keeps the account safe. */
export function SecuritySettings(props: {
  readonly onSignOut: (from: SignOutFrom) => void;
}): ReactElement {
  return AppAddress.inHomeAssistant ? (
    <HomeAssistantSecurity />
  ) : (
    <PasswordSecurity onSignOut={props.onSignOut} />
  );
}

/** What keeps the account safe: the password, the second step, and the devices signed in. */
function PasswordSecurity(props: {
  readonly onSignOut: (from: SignOutFrom) => void;
}): ReactElement {
  const { notify } = useController();
  const { report, setReport, error, load, fail } = useSecurityReport();
  const [changing, setChanging] = useState(false);
  return (
    <>
      <IntegrationSection title="Password" error={null} list={null}>
        {changing ? (
          <ChangePassword
            onCancel={() => {
              setChanging(false);
            }}
            onDone={(ended) => {
              setChanging(false);
              notify(
                ended === 0
                  ? "Changed your password"
                  : `Changed your password and ${DeviceText.ended(ended)}`,
              );
              load();
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setChanging(true);
            }}
          >
            Change Password
          </button>
        )}
      </IntegrationSection>
      {report === null ? null : (
        <>
          <TwoStepSettings
            status={report.twoStep}
            onChange={(twoStep) => {
              // Right also when the server cannot be asked just now.
              setReport({ ...report, twoStep });
              load();
            }}
          />
          <RecoveryEmail
            status={report.recoveryEmail}
            onChange={(recoveryEmail) => {
              setReport({ ...report, recoveryEmail });
              load();
            }}
          />
        </>
      )}
      <Sessions
        devices={report?.devices ?? null}
        error={error}
        onChange={load}
        onError={fail}
        onSignOut={props.onSignOut}
      />
      {report === null ? null : <Activity events={report.events} />}
    </>
  );
}
